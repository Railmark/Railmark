package drivers

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"

	"railmark/internal/automation/capability/contract"
)

type desktopConfig struct {
	PID      int               `json:"pid"`
	WindowID uint64            `json:"windowId"`
	Region   string            `json:"region"`
	Label    string            `json:"label"`
	Values   map[string]string `json:"values,omitempty"`
}

var (
	bundleName       = regexp.MustCompile(`^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)+$`)
	protectedApp     = regexp.MustCompile(`(?i)(terminal|iterm|powershell|cmd\.exe|console|keychain|1password|settings|systempreferences|chrome|edge|safari|firefox|webkit|ego|browser|cursor|vscode|datagrip|mysql|navicat|dbeaver|postgre|sql|shell)`)
	protectedElement = regexp.MustCompile(`(?i)(password|passcode|otp|secret|keychain|credential|token|payment|delete|execute|publish|confirm|submit|transfer|run command|upload|download|payment|支付|执行|删除|确认|提交|发布|密码|验证码|上传|下载|转账)`)
	elementToken     = regexp.MustCompile(`^s[0-9a-f]{8}:[0-9]+$`)
)

func desktopBinding(b contract.Binding) (c desktopConfig, err error) {
	if !decode(b.Config, &c) || c.PID < 1 || c.WindowID == 0 || !key.MatchString(c.Region) || !validValues(c.Values) ||
		!safeText(c.Label) || len([]rune(c.Label)) < 2 || len(c.Label) > 100 || strings.Contains(c.Label, "|") ||
		protectedElement.MatchString(c.Label) {
		return c, invalid
	}
	switch runtime.GOOS {
	case "darwin":
		if !bundleName.MatchString(b.Endpoint) {
			return c, invalid
		}
	case "windows", "linux":
		if !filepath.IsAbs(b.Endpoint) || filepath.Clean(b.Endpoint) != b.Endpoint {
			return c, invalid
		}
	default:
		return c, unavailable
	}
	if b.Capability != "desktop.observe" && b.Capability != "desktop.interact" {
		return c, invalid
	}
	if b.Capability == "desktop.interact" && protectedApp.MatchString(b.Endpoint) {
		return c, denied
	}
	return c, nil
}

type control struct {
	Role, Label       string
	Value             json.RawMessage
	Token             string `json:"element_token"`
	Disabled          bool
	Secure, Protected bool
}

type tree struct {
	PID                    int
	Window                 uint64 `json:"window_id"`
	Truncated              bool
	Degraded               string `json:"degraded_reason"`
	Revision               uint64 `json:"ui_tree_revision"`
	Elements, Observations []control
}

func (t tree) find(c desktopConfig) (field, string, error) {
	if (t.PID != 0 && c.PID != t.PID) || (t.Window != 0 && c.WindowID != t.Window) || t.Truncated || t.Degraded != "" {
		return field{}, "", denied
	}
	var f field
	var token string
	for _, el := range append(t.Elements, t.Observations...) {
		if el.Label != c.Label {
			continue
		}
		if f.Role != "" || el.Secure || el.Protected || protectedElement.MatchString(el.Role) {
			return field{}, "", denied
		}
		role := strings.TrimPrefix(strings.ToLower(el.Role), "ax")
		switch role {
		case "statictext", "text", "label", "group", "cell", "edit", "button", "textbox", "textfield", "textarea", "checkbox", "list", "scrollarea":
		default:
			return field{}, "", denied
		}
		var value string
		if len(el.Value) > 0 && json.Unmarshal(el.Value, &value) != nil {
			var on bool
			if json.Unmarshal(el.Value, &on) != nil {
				return field{}, "", failure
			}
			if on {
				value = "true"
			} else {
				value = "false"
			}
		}
		if value == "" && (role == "button" || role == "statictext" || role == "text" || role == "label") {
			value = el.Label
		}
		if !safeText(value) {
			return field{}, "", denied
		}
		f = field{value, role}
		if !el.Disabled && elementToken.MatchString(el.Token) {
			token = el.Token
		}
	}
	return f, token, nil
}

func (m *mcp) read(ctx context.Context, c desktopConfig) (field, string, uint64, error) {
	var t tree
	err := m.tool(ctx, "get_window_state", object{"pid": c.PID, "window_id": c.WindowID, "query": c.Label,
		"tree_format": "elements", "max_elements": 500, "include_screenshot": false, "include_accessibility_tree": true}, &t)
	if err != nil {
		return field{}, "", 0, err
	}
	if t.PID != c.PID || t.Window != c.WindowID {
		return field{}, "", 0, denied
	}
	f, token, err := t.find(c)
	return f, token, t.Revision, err
}

func nativeAction(f field, token string, revision uint64, a action, v string) (string, object, error) {
	if token == "" || revision == 0 {
		return "", nil, stale
	}
	args := object{"element_token": token, "ui_tree_revision": revision, "delivery_mode": "background"}
	switch a.Action {
	case "click":
		if f.Role == "button" || f.Role == "checkbox" {
			return "click", args, nil
		}
	case "fill":
		// type_text inserts at a caret; never append to existing content.
		if f.Status == "" && (f.Role == "edit" || f.Role == "textbox" || f.Role == "textfield" || f.Role == "textarea") {
			args["text"] = v
			return "type_text", args, nil
		}
	case "scroll":
		if f.Role == "list" || f.Role == "scrollarea" {
			args["direction"] = a.Direction
			args["amount"] = 1
			return "scroll", args, nil
		}
	}
	return "", nil, denied
}

func (s *session) cua(ctx context.Context, b contract.Binding, r contract.Request, a action) error {
	c, _ := desktopBinding(b)
	var value string
	if a.Action == "" {
		var in struct{ Region string }
		if !decode(string(r.Input), &in) || in.Region != c.Region {
			return invalid
		}
	} else {
		var err error
		value, err = a.value(c.Values, r)
		if err != nil {
			return err
		}
	}
	// Revision numbers and element tokens belong to one MCP runtime.
	m := s.native
	if m == nil {
		if a.Action != "" {
			return stale
		}
		dir, e := os.MkdirTemp("", "railmark-desktop-")
		if e != nil {
			return unavailable
		}
		interactive := b.Capability == "desktop.interact"
		m, e = connectCua(ctx, b, s.binary, dir, interactive)
		if e != nil {
			os.RemoveAll(dir)
			return e
		}
		if interactive {
			s.native = m
		} else {
			defer m.close()
		}
	}
	if m.daemon != nil && !matchesNativeApp(b) {
		return denied
	}
	f, token, rev, err := m.read(ctx, c)
	if err != nil {
		return err
	}
	if a.Action != "" {
		if f != s.Field || s.revision != rev {
			return stale
		}
		tool, args, e := nativeAction(f, token, rev, a, value)
		if e != nil {
			return e
		}
		args["target"] = object{"kind": "window", "pid": c.PID, "window_id": c.WindowID}
		var reply struct{ Effect string }
		if m.tool(ctx, tool, args, &reply) != nil {
			return uncertain
		}
		if reply.Effect == "refused" {
			return denied
		}
		previous := f
		f, _, rev, err = m.read(ctx, c)
		if err != nil || f.Role != previous.Role || (a.Action == "fill" && f.Status != value) {
			return uncertain
		}
		if previous.Role == "checkbox" && a.Action == "click" {
			pair := previous.Status + ":" + f.Status
			if pair != "0:1" && pair != "1:0" && pair != "false:true" && pair != "true:false" {
				return uncertain
			}
		} else if a.Action != "fill" && reply.Effect != "applied" {
			return uncertain
		}
	}
	s.Field, s.revision = f, rev
	return nil
}
