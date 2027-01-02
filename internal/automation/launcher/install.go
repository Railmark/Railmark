package launcher

import (
	"bufio"
	"bytes"
	"context"
	"io"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"

	"railmark/internal/automation/cli"
	"railmark/internal/platform"
	"railmark/lib/i18n"
)

type installStep struct {
	name string
	args []string
	env  []string
}
type installSpec struct {
	label string
	steps []installStep
	note  string
}

var toolLabels = map[string]string{
	"claude": "Claude Code", "codex": "Codex", "gemini": "Gemini CLI",
	"opencode": "OpenCode", "pi": "Pi", "playwright": "Playwright",
	"dingtalk": "DingTalk DWS", "cua": "Cua Driver", "ego": "Ego Lite",
}

const egoDarwinInstallScript = `set -eu
TEMP_DIR="" MOUNT_DIR="" DMG_ATTACHED=""
cleanup() { [ "$DMG_ATTACHED" = "1" ] && hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || true; [ -n "$TEMP_DIR" ] && [ -d "$TEMP_DIR" ] && rm -rf "$TEMP_DIR" >/dev/null 2>&1 || true; }
trap cleanup EXIT HUP INT TERM
[ "$(uname -m)" = "arm64" ] && URL="https://cdn.ego.app/setup/macos/arm64/egolite-fHoqgZ74bOEM.dmg" || URL="https://cdn.ego.app/setup/macos/x64/egolite-fHoqgZ74bOEM.dmg"
TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/ego-lite-install.XXXXXX"); MOUNT_DIR="$TEMP_DIR/mount"; mkdir -p "$MOUNT_DIR"
curl -fL --retry 3 --output "$TEMP_DIR/egolite.dmg" "$URL"
hdiutil attach "$TEMP_DIR/egolite.dmg" -nobrowse -readonly -mountpoint "$MOUNT_DIR" >/dev/null; DMG_ATTACHED="1"
APP_IN_DMG=$(find "$MOUNT_DIR" -maxdepth 2 -type d -iname "ego lite.app" | head -n 1)
[ -n "$APP_IN_DMG" ] || { echo "error: ego lite.app not found in installer" >&2; exit 1; }
TARGET_DIR="/Applications"; [ -w "$TARGET_DIR" ] || { TARGET_DIR="$HOME/Applications"; mkdir -p "$TARGET_DIR"; }
rm -rf "$TARGET_DIR/ego lite.app"; ditto "$APP_IN_DMG" "$TARGET_DIR/ego lite.app"
xattr -dr com.apple.quarantine "$TARGET_DIR/ego lite.app" >/dev/null 2>&1 || true
open "$TARGET_DIR/ego lite.app"`

var npmPackages = map[string][]string{
	"claude":   {"@anthropic-ai/claude-code"},
	"codex":    {"@openai/codex"},
	"gemini":   {"@google/gemini-cli"},
	"opencode": {"opencode-ai"},
	"pi":       {"@mariozechner/pi-coding-agent"},
	"dingtalk": {"dingtalk-workspace-cli", "DWS_NO_SKILLS=1"},
}

func installSpecFor(toolID, goOS, home string, find func(string, string) string) (installSpec, error) {
	label := toolLabels[toolID]
	if pkg, ok := npmPackages[toolID]; ok {
		npm := find("npm", home)
		if npm == "" {
			return installSpec{}, i18n.New("未找到 npm，请先安装 Node.js")
		}
		return installSpec{label: label, steps: []installStep{{name: npm, args: []string{"install", "-g", pkg[0]}, env: pkg[1:]}}}, nil
	}
	switch toolID {
	case "playwright":
		npm, npx := find("npm", home), find("npx", home)
		if npm == "" {
			return installSpec{}, i18n.New("未找到 npm，请先安装 Node.js")
		}
		if npx == "" {
			return installSpec{}, i18n.New("未找到 npx，请先安装 Node.js")
		}
		return installSpec{label: label, steps: []installStep{
			{name: npm, args: []string{"install", "-g", "playwright"}},
			{name: npx, args: []string{"--yes", "playwright", "install", "chromium"}},
		}}, nil
	case "cua":
		if goOS != "darwin" {
			return installSpec{}, i18n.New("当前系统暂不支持一键安装 Cua Driver，请前往官网下载安装")
		}
		bash := find("bash", home)
		if bash == "" {
			return installSpec{}, i18n.Errorf("未找到 %s，无法执行安装", "bash")
		}
		return installSpec{label: label, steps: []installStep{{name: bash, args: []string{"-c", "curl -fsSL https://cua.ai/driver/install.sh | /bin/bash"}}}}, nil
	case "ego":
		if goOS != "darwin" {
			return installSpec{}, i18n.New("当前系统暂不支持一键安装 Ego Lite，请前往官网下载安装")
		}
		note := i18n.Text("已打开 Ego Lite，请完成首次引导以注册 ego-browser 命令")
		if app := findEgoAppBundle(home); app != "" {
			openBin := find("open", home)
			if openBin == "" {
				return installSpec{}, i18n.Errorf("未找到 %s，无法执行安装", "open")
			}
			return installSpec{label: label, steps: []installStep{{name: openBin, args: []string{app}}}, note: note}, nil
		}
		sh := find("sh", home)
		if sh == "" {
			return installSpec{}, i18n.Errorf("未找到 %s，无法执行安装", "sh")
		}
		return installSpec{label: label, steps: []installStep{{name: sh, args: []string{"-c", egoDarwinInstallScript}}}, note: note}, nil
	default:
		return installSpec{}, i18n.Errorf("不支持一键安装：%s", toolID)
	}
}

func InstallTool(ctx context.Context, toolID string, emit func(LauncherInstallEvent)) (LauncherToolStatus, error) {
	if emit == nil {
		emit = func(LauncherInstallEvent) {}
	}
	home, _ := os.UserHomeDir()
	spec, err := installSpecFor(toolID, runtime.GOOS, home, cli.FindCLI)
	if err != nil {
		return LauncherToolStatus{}, err
	}
	emit(LauncherInstallEvent{ToolID: toolID, Percent: 5, Line: i18n.Text("正在准备安装 %s…", spec.label)})
	ctx, unregister := registerInstall(ctx, toolID)
	defer unregister()
	if err := runInstallSteps(ctx, toolID, spec.label, spec.steps, cli.CLIEnv(home), emit); err != nil {
		return LauncherToolStatus{}, err
	}
	if spec.note != "" {
		emit(LauncherInstallEvent{ToolID: toolID, Percent: 95, Line: spec.note})
	}
	status, ok := ProbeTool(toolID)
	if !ok || !status.Available {
		return status, i18n.Errorf("%s 安装已完成，但未检测到可执行文件。请检查 PATH 或重启应用后重试", spec.label)
	}
	emit(LauncherInstallEvent{ToolID: toolID, Percent: 100, Line: i18n.Text("%s 安装完成", spec.label)})
	return status, nil
}

func runInstallSteps(ctx context.Context, toolID, label string, steps []installStep, baseEnv []string, emit func(LauncherInstallEvent)) error {
	var mu sync.Mutex
	total := max(1, len(steps))
	for idx, step := range steps {
		if strings.TrimSpace(step.name) == "" {
			return i18n.New("安装命令不能为空")
		}
		pct, endPct := 10+(idx*80)/total, 10+((idx+1)*80)/total
		cmd := exec.CommandContext(ctx, step.name, step.args...)
		platform.Configure(cmd)
		env := append([]string(nil), baseEnv...)
		for _, kv := range step.env {
			if k, v, ok := strings.Cut(kv, "="); ok {
				env = cli.WithEnv(env, k, v)
			}
		}
		cmd.Env = env
		stdout, err := cmd.StdoutPipe()
		if err != nil {
			return err
		}
		stderr, err := cmd.StderrPipe()
		if err != nil {
			return err
		}
		if err := cmd.Start(); err != nil {
			return i18n.Errorf("安装 %s 失败：%s", label, err.Error())
		}
		var wg sync.WaitGroup
		pump := func(r io.Reader) {
			defer wg.Done()
			sc := bufio.NewScanner(r)
			sc.Buffer(make([]byte, 4096), 256*1024)
			sc.Split(scanCRLF)
			for sc.Scan() {
				line := strings.TrimSpace(sc.Text())
				if line == "" {
					continue
				}
				mu.Lock()
				if pct < endPct-1 {
					pct++
				}
				emit(LauncherInstallEvent{ToolID: toolID, Percent: pct, Line: line})
				mu.Unlock()
			}
		}
		wg.Add(2)
		go pump(stdout)
		go pump(stderr)
		wg.Wait()
		if err := cmd.Wait(); err != nil {
			if ctx.Err() != nil {
				return cli.OperationError(ctx, "安装 %s", label)
			}
			return i18n.Errorf("安装 %s 失败：%s", label, err.Error())
		}
	}
	return nil
}

func scanCRLF(data []byte, atEOF bool) (int, []byte, error) {
	if atEOF && len(data) == 0 {
		return 0, nil, nil
	}
	if i := bytes.IndexAny(data, "\r\n"); i >= 0 {
		return i + 1, data[:i], nil
	}
	if atEOF {
		return len(data), data, nil
	}
	return 0, nil, nil
}
