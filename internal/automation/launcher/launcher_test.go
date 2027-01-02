package launcher

import (
	"context"
	"runtime"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/bot"
	"railmark/lib/i18n"
)

func TestDetectEnvironmentIncludesAllTools(t *testing.T) {
	runners := []bot.BotRunnerInfo{
		{ID: "claude", Available: true, BinaryPath: "/usr/local/bin/claude", DetectedModel: "claude-sonnet-4"},
		{ID: "codex", Available: false},
		{ID: "gemini", Available: false},
		{ID: "antigravity", Available: true, BinaryPath: "/usr/local/bin/agy"},
		{ID: "cursor", Available: false},
		{ID: "opencode", Available: false},
		{ID: "pi", Available: false},
	}
	env := detectEnvironment("darwin", t.TempDir(), runners, func(string, string) bool { return false })
	if env.Platform != "darwin" {
		t.Fatalf("unexpected platform: %s", env.Platform)
	}
	expected := map[string]string{
		"claude": "primary", "codex": "primary",
		"gemini": "runner", "antigravity": "runner", "cursor": "runner", "opencode": "runner", "pi": "runner",
		"ego": "extension", "playwright": "extension", "dingtalk": "extension", "cua": "extension",
		"git": "foundation", "node": "foundation", "postgres": "foundation", "mysql": "foundation", "sqlite": "foundation", "mcp": "foundation",
	}
	if len(env.Tools) != len(expected) {
		t.Fatalf("expected %d tools, got %d", len(expected), len(env.Tools))
	}
	seen := map[string]LauncherToolStatus{}
	for _, tool := range env.Tools {
		if want, ok := expected[tool.ID]; !ok || tool.Group != want {
			t.Fatalf("unexpected tool entry: %+v", tool)
		}
		seen[tool.ID] = tool
	}
	if !seen["claude"].Available || seen["claude"].Model != "claude-sonnet-4" || !seen["claude"].Installable {
		t.Fatalf("unexpected claude status: %+v", seen["claude"])
	}
	if seen["cua"].NeedsPerm {
		t.Fatalf("expected cua.NeedsPerm=false when accessibility is granted")
	}
	for _, builtin := range []string{"postgres", "mysql", "sqlite", "mcp"} {
		if !seen[builtin].Available || seen[builtin].Installable {
			t.Fatalf("unexpected builtin status for %s: %+v", builtin, seen[builtin])
		}
	}
}

func TestInstallWhitelistAndSpecs(t *testing.T) {
	fakeFind := func(name, _ string) string { return "/bin/" + name }
	for _, bad := range []string{"", "rm -rf /", "git", "node", "cursor", "antigravity", "postgres", "claude && whoami"} {
		if _, err := installSpecFor(bad, "darwin", t.TempDir(), fakeFind); err == nil {
			t.Fatalf("expected error for disallowed toolID %q", bad)
		}
	}
	pw, err := installSpecFor("playwright", "darwin", t.TempDir(), fakeFind)
	if err != nil || len(pw.steps) != 2 {
		t.Fatalf("unexpected playwright spec: %+v, err=%v", pw, err)
	}
	dws, err := installSpecFor("dingtalk", "linux", t.TempDir(), fakeFind)
	if err != nil || len(dws.steps) != 1 || dws.steps[0].args[2] != "dingtalk-workspace-cli" {
		t.Fatalf("unexpected dingtalk spec: %+v, err=%v", dws, err)
	}
	if _, err := installSpecFor("cua", "windows", t.TempDir(), fakeFind); err == nil {
		t.Fatalf("expected cua install rejection on windows")
	}
	if _, err := installSpecFor("ego", "windows", t.TempDir(), fakeFind); err == nil {
		t.Fatalf("expected ego install rejection on windows")
	}
	if _, err := installSpecFor("claude", "darwin", t.TempDir(), func(string, string) string { return "" }); err == nil {
		t.Fatalf("expected error when npm is missing")
	}
}

func TestRunInstallStepsStreamingAndCancel(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses POSIX sh")
	}
	var events []LauncherInstallEvent
	step := installStep{name: "/bin/sh", args: []string{"-c", "echo line-one; printf 'step-two\\rstep-three\\n'; echo err-line >&2"}}
	if err := runInstallSteps(context.Background(), "claude", "Claude Code", []installStep{step}, nil, func(ev LauncherInstallEvent) {
		events = append(events, ev)
	}); err != nil {
		t.Fatalf("unexpected streaming error: %v", err)
	}
	var lines []string
	for _, ev := range events {
		lines = append(lines, ev.Line)
	}
	joined := strings.Join(lines, "|")
	for _, want := range []string{"line-one", "step-two", "step-three", "err-line"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in streamed lines: %q", want, joined)
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	previous := i18n.Chinese()
	i18n.SetChinese(true)
	t.Cleanup(func() { i18n.SetChinese(previous) })

	cancelStep := installStep{name: "/bin/sh", args: []string{"-c", "echo starting; sleep 10"}}
	err := runInstallSteps(ctx, "claude", "Claude Code", []installStep{cancelStep}, nil, func(LauncherInstallEvent) {})
	if err == nil || !strings.Contains(err.Error(), "超时") {
		t.Fatalf("expected timeout error in zh, got: %v", err)
	}
}

func TestLocalizedErrorsAndExternalURLs(t *testing.T) {
	previous := i18n.Chinese()
	t.Cleanup(func() { i18n.SetChinese(previous) })

	i18n.SetChinese(false)
	_, err := InstallTool(context.Background(), "unknown-tool", nil)
	if got := i18n.Display(err).Error(); !strings.Contains(got, "not supported") {
		t.Fatalf("expected English unsupported error, got: %q", got)
	}
	if _, err := ExternalTargetURL("accessibility", "windows"); !strings.Contains(i18n.Display(err).Error(), "not supported") {
		t.Fatalf("expected English accessibility error, got: %v", i18n.Display(err))
	}
	url, err := ExternalTargetURL("accessibility", "darwin")
	if err != nil || !strings.HasPrefix(url, "x-apple.systempreferences:") {
		t.Fatalf("unexpected darwin accessibility url: %q err=%v", url, err)
	}
	if url, err := ExternalTargetURL("cursor", "darwin"); err != nil || !strings.HasPrefix(url, "https://") {
		t.Fatalf("unexpected cursor url: %q err=%v", url, err)
	}

	i18n.SetChinese(true)
	_, err = InstallTool(context.Background(), "unknown-tool", nil)
	if got := i18n.Display(err).Error(); !strings.Contains(got, "不支持一键安装") {
		t.Fatalf("expected Chinese unsupported error, got: %q", got)
	}
}

func TestCancelInstallTerminatesActiveRun(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses POSIX sh")
	}
	previous := i18n.Chinese()
	i18n.SetChinese(true)
	t.Cleanup(func() { i18n.SetChinese(previous) })

	if CancelInstall("claude") {
		t.Fatalf("expected false when no install is active")
	}
	ctx, unregister := registerInstall(context.Background(), "claude")
	defer unregister()

	done := make(chan error, 1)
	started := make(chan struct{}, 1)
	go func() {
		step := installStep{name: "/bin/sh", args: []string{"-c", "echo ready; sleep 10"}}
		done <- runInstallSteps(ctx, "claude", "Claude Code", []installStep{step}, nil, func(ev LauncherInstallEvent) {
			if strings.Contains(ev.Line, "ready") {
				select {
				case started <- struct{}{}:
				default:
				}
			}
		})
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatalf("install step did not start in time")
	}
	if !CancelInstall("claude") {
		t.Fatalf("expected CancelInstall to cancel active install")
	}
	select {
	case err := <-done:
		if err == nil || !strings.Contains(err.Error(), "已取消") {
			t.Fatalf("expected canceled error, got: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("install step did not stop after CancelInstall")
	}
}

func TestCuaPermissionDetection(t *testing.T) {
	if parseCuaNeedsPerm([]byte(`{"accessibility":true}`)) {
		t.Fatalf("expected false when accessibility is true")
	}
	if !parseCuaNeedsPerm([]byte(`{"accessibility":false}`)) {
		t.Fatalf("expected true when accessibility is false")
	}
	if parseCuaNeedsPerm([]byte(`{"daemon_running":true}`)) || parseCuaNeedsPerm([]byte(`invalid`)) {
		t.Fatalf("expected false on missing field or invalid json")
	}
	if resolveCuaNeedsPerm("windows", true, "/bin/cua", "/tmp", func(string, string) bool { return true }) {
		t.Fatalf("expected false on non-darwin")
	}
	if resolveCuaNeedsPerm("darwin", false, "", "/tmp", func(string, string) bool { return true }) {
		t.Fatalf("expected false when cua is not installed")
	}
	if resolveCuaNeedsPerm("darwin", true, "/bin/cua", "/tmp", func(string, string) bool { return false }) {
		t.Fatalf("expected false when check reports granted")
	}
	if !resolveCuaNeedsPerm("darwin", true, "/bin/cua", "/tmp", func(string, string) bool { return true }) {
		t.Fatalf("expected true when check reports denied")
	}
}
