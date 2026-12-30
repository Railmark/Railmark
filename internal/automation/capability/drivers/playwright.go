package drivers

import (
	"context"
	_ "embed"
	"encoding/json"
	"os"
	"path/filepath"

	"railmark/internal/automation/capability/contract"
)

//go:embed playwright.mjs
var playwrightScript string

// Never resolve Node packages relative to a business repository or a data
// source. A developer may explicitly pin their installed module directory.
func playwrightModule() string {
	home, _ := os.UserHomeDir()
	exe, _ := os.Executable()
	for _, root := range []string{os.Getenv("RAILMARK_PLAYWRIGHT_DIR"),
		filepath.Join(filepath.Dir(exe), "node_modules", "playwright"),
		filepath.Join(filepath.Dir(exe), "..", "Resources", "node_modules", "playwright"),
		filepath.Join(home, ".local", "share", "railmark", "node_modules", "playwright")} {
		if !filepath.IsAbs(root) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(root, "package.json"))
		var info struct{ Name, Version string }
		if err != nil || json.Unmarshal(raw, &info) != nil || info.Name != "playwright" || info.Version != "1.65.2" {
			continue
		}
		return filepath.Clean(root)
	}
	return ""
}

func openBrowser(bin, dir string) (*pipe, error) {
	mod := playwrightModule()
	if mod == "" {
		return nil, unavailable
	}
	return startPipe(bin, dir, runtimeEnv(), "--input-type=module", "--eval", playwrightScript, mod)
}

func (s *session) playwright(ctx context.Context, b contract.Binding, r contract.Request, a action) error {
	cfg, _ := webBinding(b)
	if a.Action == "" {
		address, err := resolveURL(b, cfg, r.Input)
		if err != nil {
			return err
		}
		s.address = address
		dir, err := os.MkdirTemp("", "railmark-playwright-")
		if err != nil {
			return unavailable
		}
		s.browser, err = openBrowser(s.binary, dir)
		if err != nil {
			os.RemoveAll(dir)
			return err
		}
	}
	if s.browser == nil {
		return stale
	}
	var value string
	if a.Action != "" {
		var err error
		value, err = a.value(cfg.Values, r)
		if err != nil {
			return err
		}
	}
	input := object{"url": s.address, "selector": cfg.Selector, "action": a.Action, "direction": a.Direction, "previous": s.Field, "value": value}
	var reply struct {
		Field field
		Code  string
	}
	if err := s.browser.exchange(ctx, input, &reply); err != nil {
		if a.Action != "" {
			return uncertain
		}
		return failure
	}
	switch contract.Error(reply.Code) {
	case "":
		s.Field = reply.Field
		return nil
	case denied, stale, uncertain, failure, contract.Error("LOGIN_REQUIRED"):
		return contract.Error(reply.Code)
	}
	return failure
}
