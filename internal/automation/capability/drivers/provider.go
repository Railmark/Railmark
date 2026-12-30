// Package drivers implements the host-controlled Ego and Cua adapters.
// The broker authenticates the request and consumes action approval before Execute.
package drivers

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"railmark/internal/automation/capability/contract"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
)

const (
	invalid     = contract.Error("INVALID_INPUT")
	denied      = contract.Error("SCOPE_DENIED")
	stale       = contract.Error("STALE_REF")
	unavailable = contract.Error("UNAVAILABLE")
	failure     = contract.Error("PROVIDER_ERROR")
	uncertain   = contract.Error("EFFECT_UNKNOWN")
)

type provider string

func New(id string) contract.Provider { return provider(id) }

// Executable lets the broker tie verification to the actual installation, so
// replacing or upgrading a binary invalidates the previous approval.
func (p provider) Executable() string { return executable(string(p)) }

func executable(id string) string {
	if id == "ego" {
		id = "ego-browser"
	} else if id == "playwright" {
		if playwrightModule() == "" {
			return ""
		}
		id = "node"
	} else if id != "cua-driver" {
		return ""
	}
	home, _ := os.UserHomeDir()
	path := cli.FindCLI(id, home)
	if !filepath.IsAbs(path) {
		return ""
	}
	return path
}

// Available does not start a vendor process or inspect any window.
func Available(id string) bool { return executable(id) != "" }

// Pass only the OS process environment needed by installed GUI clients. Never
// inherit CLI provider keys, arbitrary Node startup options or MCP overrides.
func runtimeEnv() []string {
	home, _ := os.UserHomeDir()
	var out []string
	for _, s := range cli.CLIEnv(home) {
		key, _, _ := strings.Cut(s, "=")
		switch strings.ToUpper(key) {
		case "HOME", "USERPROFILE", "LANG", "LC_ALL", "PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LOCALAPPDATA", "APPDATA", "XDG_RUNTIME_DIR", "WAYLAND_DISPLAY", "DISPLAY":
			out = append(out, s)
		}
	}
	return out
}

func decode(s string, dst any) bool {
	if len(s) == 0 || len(s) > 16384 || !utf8.ValidString(s) {
		return false
	}
	d := json.NewDecoder(strings.NewReader(s))
	d.DisallowUnknownFields()
	return d.Decode(dst) == nil && d.Decode(new(any)) == io.EOF
}

var key = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)

func safeText(s string) bool {
	return len(s) <= 1024 && utf8.ValidString(s) && !strings.ContainsAny(s, "\x00\r\n\t") && !evidence.PrivateText(s)
}

func validValues(values map[string]string) bool {
	if len(values) > 16 {
		return false
	}
	for k, v := range values {
		if !key.MatchString(k) || !safeText(v) || v == "" {
			return false
		}
	}
	return true
}

func (p provider) check(b contract.Binding) error {
	if b.Secret != "" || b.Provider != string(p) || !key.MatchString(b.ID) {
		return invalid
	}
	if strings.HasSuffix(b.Capability, ".interact") && b.Environment != "test" {
		return denied
	}
	switch p {
	case "ego", "playwright":
		_, err := webBinding(b)
		return err
	case "cua-driver":
		_, err := desktopBinding(b)
		return err
	}
	return unavailable
}

func (p provider) Verify(ctx context.Context, b contract.Binding) error {
	if err := p.check(b); err != nil {
		return err
	}
	bin := executable(string(p))
	if bin == "" {
		return unavailable
	}
	ctx, cancel := context.WithTimeout(ctx, p.timeout(5*time.Second))
	defer cancel()
	dir, err := os.MkdirTemp("", "railmark-probe-")
	if err != nil {
		return unavailable
	}
	defer os.RemoveAll(dir)
	if p == "cua-driver" {
		return verifyCua(ctx, b, bin, dir)
	}
	if p == "playwright" {
		probe, err := openBrowser(bin, dir)
		if err != nil {
			return err
		}
		defer probe.close()
		var report struct{ Ready bool }
		if probe.exchange(ctx, object{"probe": true}, &report) != nil || !report.Ready {
			return unavailable
		}
		return nil
	}
	// Ego 0.6.6.28 writes its version to stderr even on success.
	out, diagnostic, err := cli.CommandWithStderr(ctx, bin, dir, runtimeEnv(), nil, "--version")
	if err != nil || (!strings.HasPrefix(string(out), "ego-browser ") && !strings.HasPrefix(string(diagnostic), "ego-browser ")) {
		return unavailable
	}
	return nil
}

type action struct {
	Action    string `json:"action"`
	Snapshot  string `json:"snapshot"`
	Ref       string `json:"ref"`
	ValueRef  string `json:"valueRef,omitempty"`
	Direction string `json:"direction,omitempty"`
}

func (a action) value(values map[string]string, r contract.Request) (string, error) {
	switch a.Action {
	case "click":
		if a.Direction == "" && a.ValueRef == "" {
			return "", nil
		}
	case "scroll":
		if (a.Direction == "up" || a.Direction == "down") && a.ValueRef == "" {
			return "", nil
		}
	case "fill":
		v, ok := values[a.ValueRef]
		if a.Direction == "" && ok && (r.Value == "" || v == r.Value) {
			return v, nil
		}
	}
	return "", denied
}

type field struct {
	Status string `json:"status"`
	Role   string `json:"role"`
}

func (p provider) Execute(ctx context.Context, b contract.Binding, r contract.Request) (out contract.Observation, err error) {
	if err = p.check(b); err != nil {
		return
	}
	if r.Version != 1 || b.ID != r.Target || r.RunID == "" || !b.Verified {
		return out, denied
	}
	read := "web.read"
	if p == "cua-driver" {
		read = "desktop.observe"
	}
	acting := r.Capability != read
	if acting && (!strings.HasSuffix(b.Capability, ".interact") || r.Capability != b.Capability) {
		return out, denied
	}
	bin := executable(b.Provider)
	if bin == "" {
		return out, unavailable
	}
	timeout := p.timeout(10 * time.Second)
	if p == "playwright" && acting {
		timeout = 10 * time.Second
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var a action
	if acting && (!decode(string(r.Input), &a) || a.Ref == "" || a.Snapshot == "") {
		return out, invalid
	}
	state, finish, err := reserve(b, r, a, bin, cancel)
	if err != nil {
		return out, err
	}
	defer func() { finish(err == nil && !out.Empty && strings.HasSuffix(b.Capability, ".interact")) }()
	if p == "ego" {
		err = state.ego(ctx, b, r, a)
	} else if p == "playwright" {
		err = state.playwright(ctx, b, r, a)
	} else {
		err = state.cua(ctx, b, r, a)
	}
	if err != nil {
		return out, err
	}
	if ctx.Err() != nil {
		if acting {
			return out, uncertain
		}
		return out, ctx.Err()
	}
	if state.Field.Role == "" {
		out.Empty = true
		return out, nil
	}
	if !safeText(state.Field.Status) || !safeText(state.Field.Role) {
		return out, denied
	}
	data, _ := json.Marshal(state.Field)
	out.Value, out.Role = string(data), state.Field.Role
	if strings.HasSuffix(b.Capability, ".interact") {
		out.Snapshot, out.Ref = state.rotate()
	}
	return out, nil
}
