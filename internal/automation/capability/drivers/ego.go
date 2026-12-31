package drivers

import (
	"context"
	_ "embed"
	"encoding/json"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"railmark/internal/automation/capability/contract"
	"railmark/internal/automation/cli"
)

//go:embed ego.mjs
var egoScript string

type webConfig struct {
	View     string            `json:"view"`
	Selector string            `json:"selector"`
	Values   map[string]string `json:"values,omitempty"`
}

var (
	pageSelector = regexp.MustCompile(`^(?:#[a-zA-Z_][a-zA-Z0-9_-]{0,95}|\[data-testid="[a-zA-Z0-9_-]{1,96}"\])$`)
	webPath      = regexp.MustCompile(`^/[a-zA-Z0-9./_~-]*$`)
	hostName     = regexp.MustCompile(`^[A-Za-z0-9.-]+(?::[0-9]{1,5})?$`)
	orderID      = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
	login        = regexp.MustCompile(`(?i)(^|[/._-])(login|signin|sign-in|passport|sso|oauth)([/._-]|$)`)
)

func webBinding(b contract.Binding) (c webConfig, err error) {
	if !decode(b.Config, &c) || !key.MatchString(c.View) || !pageSelector.MatchString(c.Selector) || !validValues(c.Values) {
		return c, invalid
	}
	if b.Capability != "web.read" && b.Capability != "web.interact" {
		return c, invalid
	}
	example := strings.Replace(b.Endpoint, "/{orderId}", "/T42", 1)
	u, e := url.Parse(example)
	if e != nil || len(example) > 2048 || u.String() != example || !hostName.MatchString(u.Host) || u.User != nil || u.Hostname() == "" ||
		u.Fragment != "" || u.RawQuery != "" || u.ForceQuery || login.MatchString(u.Path) || !webPath.MatchString(u.Path) || strings.Contains(u.Path, "//") {
		return c, invalid
	}
	for _, part := range strings.Split(u.Path, "/") {
		if part == ".." || part == "." {
			return c, invalid
		}
	}
	if u.Scheme != "https" && !(b.Environment == "test" && u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost")) {
		return c, denied
	}
	if b.Provider == "playwright" && (b.Environment != "test" || u.Hostname() != "127.0.0.1" || u.Scheme != "http" || u.Port() == "") {
		return c, denied
	}
	if strings.Contains(b.Endpoint, "{orderId}") && !strings.HasSuffix(b.Endpoint, "/{orderId}") && !strings.Contains(b.Endpoint, "/{orderId}/") {
		return c, invalid
	}
	return c, nil
}

func resolveURL(b contract.Binding, c webConfig, raw json.RawMessage) (string, error) {
	var in struct {
		View   string
		Params map[string]string
	}
	if !decode(string(raw), &in) || in.View != c.View || in.Params == nil {
		return "", invalid
	}
	if !strings.Contains(b.Endpoint, "{orderId}") {
		if len(in.Params) != 0 {
			return "", invalid
		}
		return b.Endpoint, nil
	}
	id := in.Params["orderId"]
	if len(in.Params) != 1 || !orderID.MatchString(id) || login.MatchString(id) {
		return "", invalid
	}
	return strings.Replace(b.Endpoint, "{orderId}", id, 1), nil
}

type egoInput struct {
	Space, URL, Selector, Loader string
	Previous                     field
	Action, Value, Direction     string
	Keep                         bool
}

func (s *session) ego(ctx context.Context, b contract.Binding, r contract.Request, a action) error {
	cfg, _ := webBinding(b)
	var value string
	var err error
	if a.Action == "" {
		s.address, err = resolveURL(b, cfg, r.Input)
		if err != nil {
			return err
		}
		s.space = "Railmark-" + uuid.NewString()
	} else {
		value, err = a.value(cfg.Values, r)
		if err != nil {
			return err
		}
	}
	input := egoInput{s.space, s.address, cfg.Selector, s.loader, s.Field, a.Action, value, a.Direction, b.Capability == "web.interact"}
	raw, _ := json.Marshal(input)
	dir, e := os.MkdirTemp("", "railmark-view-")
	if e != nil {
		return unavailable
	}
	defer os.RemoveAll(dir)
	out, e := cli.Command(ctx, s.binary, dir, runtimeEnv(), strings.NewReader("const job = "+string(raw)+";\n"+egoScript), "nodejs")
	var report struct {
		Loader, Code string
		Field        field
		Closed       bool
	}
	ok := false
	for line := range strings.SplitSeq(string(out), "\n") {
		if data, match := strings.CutPrefix(line, "RAILMARK_VIEW "); match {
			if ok || !decode(data, &report) {
				e = failure
				break
			}
			ok = true
		}
	}
	if e != nil || !ok {
		if a.Action != "" {
			return uncertain
		}
		return failure
	}
	if report.Closed {
		s.space = ""
	}
	switch contract.Error(report.Code) {
	case stale, denied, uncertain, contract.Error("LOGIN_REQUIRED"), failure:
		return contract.Error(report.Code)
	case "":
		if report.Loader != "" && len(report.Loader) < 256 {
			s.loader, s.Field = report.Loader, report.Field
			return nil
		}
	}
	if a.Action != "" {
		return uncertain
	}
	return failure
}

func finishSpace(bin, space string) {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	dir, e := os.MkdirTemp("", "railmark-space-")
	if e != nil {
		return
	}
	defer os.RemoveAll(dir)
	name, _ := json.Marshal(space)
	// useTaskSpace never claims a space the user has taken over.
	script := "const task=await useTaskSpace(" + string(name) + "); await task.finish({keep:[]});"
	_, _ = cli.Command(ctx, bin, dir, runtimeEnv(), strings.NewReader(script), "nodejs")
}
