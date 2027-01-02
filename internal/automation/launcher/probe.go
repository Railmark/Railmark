package launcher

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"railmark/internal/automation/bot"
	"railmark/internal/automation/capability/drivers"
	"railmark/internal/automation/cli"
	"railmark/lib/i18n"
)

type LauncherToolStatus struct {
	ID          string `json:"id"`
	Group       string `json:"group"`
	Available   bool   `json:"available"`
	BinaryPath  string `json:"binaryPath,omitempty"`
	Model       string `json:"model,omitempty"`
	Installable bool   `json:"installable"`
	NeedsPerm   bool   `json:"needsPerm,omitempty"`
}

type LauncherEnvironment struct {
	Platform string               `json:"platform"`
	Tools    []LauncherToolStatus `json:"tools"`
}

type LauncherInstallEvent struct {
	ToolID  string `json:"toolId"`
	Percent int    `json:"percent"`
	Line    string `json:"line"`
}

func DetectEnvironment() LauncherEnvironment {
	home, _ := os.UserHomeDir()
	return detectEnvironment(runtime.GOOS, home, bot.DetectBotRunners(), checkCuaNeedsPerm)
}

func ProbeTool(toolID string) (LauncherToolStatus, bool) {
	for _, tool := range DetectEnvironment().Tools {
		if tool.ID == toolID {
			return tool, true
		}
	}
	return LauncherToolStatus{}, false
}

func detectEnvironment(platform, home string, runners []bot.BotRunnerInfo, cuaPermCheck func(string, string) bool) LauncherEnvironment {
	byID := make(map[string]bot.BotRunnerInfo, len(runners))
	for _, r := range runners {
		byID[r.ID] = r
	}
	fromRunner := func(id, group string, installable bool) LauncherToolStatus {
		r := byID[id]
		return LauncherToolStatus{
			ID:          id,
			Group:       group,
			Available:   r.Available,
			BinaryPath:  r.BinaryPath,
			Model:       r.DetectedModel,
			Installable: installable,
		}
	}
	egoPath := cli.FindCLI("ego-browser", home)
	if egoPath == "" && platform == "darwin" {
		egoPath = findEgoAppBundle(home)
	}
	pwPath := cli.FindCLI("playwright", home)
	pwAvail := drivers.Available("playwright") || pwPath != ""
	if pwAvail && pwPath == "" {
		pwPath = driverExecutable("playwright")
	}
	dwsPath := cli.FindCLI("dws", home)
	cuaAvail := drivers.Available("cua-driver")
	cuaPath := ""
	if cuaAvail {
		cuaPath = driverExecutable("cua-driver")
	}
	gitPath := cli.FindCLI("git", home)
	nodePath := cli.FindCLI("node", home)

	tools := []LauncherToolStatus{
		fromRunner("claude", "primary", true),
		fromRunner("codex", "primary", true),
		fromRunner("gemini", "runner", true),
		fromRunner("antigravity", "runner", false),
		fromRunner("cursor", "runner", false),
		fromRunner("opencode", "runner", true),
		fromRunner("pi", "runner", true),
		{ID: "ego", Group: "extension", Available: egoPath != "", BinaryPath: egoPath, Installable: platform == "darwin"},
		{ID: "playwright", Group: "extension", Available: pwAvail, BinaryPath: pwPath, Installable: true},
		{ID: "dingtalk", Group: "extension", Available: dwsPath != "", BinaryPath: dwsPath, Installable: true},
		{ID: "cua", Group: "extension", Available: cuaAvail, BinaryPath: cuaPath, Installable: platform == "darwin", NeedsPerm: resolveCuaNeedsPerm(platform, cuaAvail, cuaPath, home, cuaPermCheck)},
		{ID: "git", Group: "foundation", Available: gitPath != "", BinaryPath: gitPath},
		{ID: "node", Group: "foundation", Available: nodePath != "", BinaryPath: nodePath},
		{ID: "postgres", Group: "foundation", Available: true},
		{ID: "mysql", Group: "foundation", Available: true},
		{ID: "sqlite", Group: "foundation", Available: true},
		{ID: "mcp", Group: "foundation", Available: true},
	}
	return LauncherEnvironment{Platform: platform, Tools: tools}
}

func driverExecutable(id string) string {
	if p, ok := drivers.New(id).(interface{ Executable() string }); ok {
		return p.Executable()
	}
	return ""
}

func parseCuaNeedsPerm(raw []byte) bool {
	var parsed struct {
		Accessibility *bool `json:"accessibility"`
	}
	return json.Unmarshal(raw, &parsed) == nil && parsed.Accessibility != nil && !*parsed.Accessibility
}

func checkCuaNeedsPerm(cuaPath, home string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()
	out, err := cli.Command(ctx, cuaPath, home, cli.CLIEnv(home), nil, "permissions", "--json")
	return err == nil && parseCuaNeedsPerm(out)
}

func resolveCuaNeedsPerm(platform string, cuaAvail bool, cuaPath, home string, check func(string, string) bool) bool {
	return platform == "darwin" && cuaAvail && cuaPath != "" && check != nil && check(cuaPath, home)
}

func findEgoAppBundle(home string) string {
	candidates := []string{"/Applications/ego lite.app"}
	if home != "" {
		candidates = append(candidates, filepath.Join(home, "Applications", "ego lite.app"))
	}
	for _, path := range candidates {
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			return path
		}
	}
	return ""
}

var externalURLs = map[string]string{
	"antigravity": "https://antigravity.google/",
	"cursor":      "https://cursor.com/downloads",
	"ego":         "https://lite.ego.app/",
	"cua":         "https://cua.ai/docs/cua-driver",
	"dingtalk":    "https://github.com/DingTalk-Real-AI/dingtalk-workspace-cli",
}

func ExternalTargetURL(target, goOS string) (string, error) {
	if target == "accessibility" {
		if goOS != "darwin" {
			return "", i18n.New("当前系统不支持打开辅助功能设置")
		}
		return "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility", nil
	}
	if url, ok := externalURLs[target]; ok {
		return url, nil
	}
	return "", i18n.Errorf("未知的外部链接目标：%s", target)
}

type activeInstall struct {
	id     uint64
	cancel context.CancelFunc
}

var (
	installsMu     sync.Mutex
	installSeq     uint64
	activeInstalls = map[string]activeInstall{}
)

func registerInstall(ctx context.Context, toolID string) (context.Context, func()) {
	childCtx, cancel := context.WithCancel(ctx)
	installsMu.Lock()
	installSeq++
	id := installSeq
	prev := activeInstalls[toolID]
	activeInstalls[toolID] = activeInstall{id: id, cancel: cancel}
	installsMu.Unlock()
	if prev.cancel != nil {
		prev.cancel()
	}
	return childCtx, func() {
		cancel()
		installsMu.Lock()
		if activeInstalls[toolID].id == id {
			delete(activeInstalls, toolID)
		}
		installsMu.Unlock()
	}
}

func CancelInstall(toolID string) bool {
	installsMu.Lock()
	entry, ok := activeInstalls[toolID]
	if ok {
		delete(activeInstalls, toolID)
	}
	installsMu.Unlock()
	if ok && entry.cancel != nil {
		entry.cancel()
		return true
	}
	return false
}
