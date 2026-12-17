package document

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"railmark/internal/testcli"
	"strings"
	"testing"

	"railmark/internal/automation/cli"
)

const egoTestLink = "https://tctech-cn-shanghai.devops.aliyuncs.com/projex/project/abc/req/123"

// fakeEgo 写一个假的 ego-browser：记录收到的脚本，并把 result 写进脚本里的 RESULT 路径。
// 测试统一隔离 HOME 和 PATH，绝不会驱动真实的 Ego Lite。
func fakeEgo(t *testing.T, result string, exitCode string, stderr string) (bin, scriptLog string) {
	t.Helper()
	bin = t.TempDir()
	scriptLog = filepath.Join(t.TempDir(), "scripts")
	body := `#!/bin/sh
[ "$#" -eq 1 ] && [ "$1" = nodejs ] || exit 9
script=$(cat)
printf '%s\n---\n' "$script" >> '` + scriptLog + `'
out=$(printf '%s\n' "$script" | sed -n 's/^const RESULT = "\(.*\)";$/\1/p' | sed 's|\\\\|/|g')
printf '%s' '` + stderr + `' >&2
if [ -n "$out" ] && [ -n '` + result + `' ]; then printf '%s' '` + result + `' > "$out"; fi
exit ` + exitCode + `
`

	if err := testcli.Write(filepath.Join(bin, "ego-browser"), []byte(body)); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	testcli.Home(t, t.TempDir())
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	return bin, scriptLog
}

// fakeClaude 写一个假的 claude，被调用时留下标记文件。
func fakeClaude(t *testing.T, bin, structured string) (marker string) {
	t.Helper()
	marker = filepath.Join(t.TempDir(), "claude-called")
	body := "#!/bin/sh\ncat >/dev/null\ntouch '" + marker + "'\nprintf '%s' '{\"type\":\"result\",\"subtype\":\"success\",\"is_error\":false,\"structured_output\":" + structured + "}'\n"
	if err := testcli.Write(filepath.Join(bin, "claude"), []byte(body)); err != nil {
		t.Fatal(err)
	}
	return marker
}

func egoResult(t *testing.T, value map[string]any) string {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestEgoReadsLinkAndClosesItsTaskSpace(t *testing.T) {
	result := egoResult(t, map[string]any{"ok": true, "title": "小时达运单数据上报需求", "text": "一、问题背景\n客户无法在企服平台打印存根。",
		"href": egoTestLink, "password": false, "bodyLength": 1100})
	bin, scripts := fakeEgo(t, result, "0", "")
	marker := fakeClaude(t, bin, `{"ok":true,"title":"x","markdown":"x","reason":""}`)
	var steps []string
	doc, err := ReadDocument(t.Context(), "claude", egoTestLink, func(step string) { steps = append(steps, step) })
	if err != nil || doc.Via != "ego" || doc.Title != "小时达运单数据上报需求" || !strings.Contains(doc.Markdown, "问题背景") || doc.SourceURL != egoTestLink {
		t.Fatalf("document = %+v, %v", doc, err)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("CLI should not run after Ego Lite succeeded")
	}
	script, _ := os.ReadFile(scripts)
	for _, want := range []string{`const SOURCE = "` + egoTestLink + `";`, "await taskSpace(NAME)", "await task.finish({ keep: [] })", `page.goto(SOURCE`} {
		if !strings.Contains(string(script), want) {
			t.Errorf("script misses %q:\n%s", want, script)
		}
	}
	if len(steps) != 1 || !strings.Contains(steps[0], "Ego Lite") {
		t.Errorf("progress = %v", steps)
	}
}

func TestEgoLoginStopsWithoutCallingCLI(t *testing.T) {
	result := egoResult(t, map[string]any{"ok": true, "title": "登录", "text": "请登录阿里云账号后继续访问云效",
		"href": "https://signin.aliyun.com/login.htm?redirect=x", "password": true, "bodyLength": 300})
	bin, _ := fakeEgo(t, result, "0", "")
	marker := fakeClaude(t, bin, `{"ok":true,"title":"x","markdown":"x","reason":""}`)
	_, err := ReadDocument(t.Context(), "claude", egoTestLink, nil)
	if err == nil || !strings.Contains(err.Error(), "需要登录") || !strings.Contains(err.Error(), "粘贴正文") {
		t.Fatalf("err = %v", err)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("CLI must be skipped when Ego Lite reports a login page")
	}
}

func TestEgoLaunchFailureFallsBackToCLI(t *testing.T) {
	bin, _ := fakeEgo(t, "", "4", "Failed to start ego lite.")
	fakeClaude(t, bin, `{"ok":true,"title":"公开页面","markdown":"公开正文","reason":""}`)
	var steps []string
	doc, err := ReadDocument(t.Context(), "claude", "https://example.org/req/1", func(step string) { steps = append(steps, step) })
	if err != nil || doc.Via != "claude" || doc.Markdown != "公开正文" {
		t.Fatalf("document = %+v, %v", doc, err)
	}
	if len(steps) != 2 || !strings.Contains(steps[1], "Claude Code") {
		t.Errorf("progress = %v", steps)
	}
}

func TestEgoAndCLIFailuresAreBothReported(t *testing.T) {
	bin, _ := fakeEgo(t, "", "4", "Failed to start ego lite.")
	fakeClaude(t, bin, `{"ok":false,"title":"","markdown":"","reason":"页面需要登录"}`)
	_, err := ReadDocument(t.Context(), "claude", egoTestLink, nil)
	if err == nil {
		t.Fatal("expected an error")
	}
	for _, want := range []string{"Ego Lite 没能启动", "Claude Code（仅公开网页）", "页面需要登录", "粘贴正文", "网页读取"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error misses %q: %v", want, err)
		}
	}
}

func TestEgoEmptyPageFallsBackToCLI(t *testing.T) {
	result := egoResult(t, map[string]any{"ok": true, "title": "", "text": "加载中", "href": egoTestLink, "password": false, "bodyLength": 3})
	bin, _ := fakeEgo(t, result, "0", "")
	marker := fakeClaude(t, bin, `{"ok":false,"title":"","markdown":"","reason":"读不到"}`)
	_, err := ReadDocument(t.Context(), "claude", egoTestLink, nil)
	if err == nil || !strings.Contains(err.Error(), "没读到正文") {
		t.Fatalf("err = %v", err)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Fatal("CLI should run after Ego Lite found no text")
	}
}

func TestEgoScriptEmbedsValuesAsJSONLiterals(t *testing.T) {
	source := "https://example.org/a?q=\"`${process.exit(1)}`\n'; //"
	script := egoScript(source, "/tmp/result \"x\".json", "名字 \"引号\"")
	first := strings.SplitN(script, "\n", 2)[0]
	literal := strings.TrimSuffix(strings.TrimPrefix(first, "const SOURCE = "), ";")
	var got string
	if err := json.Unmarshal([]byte(literal), &got); err != nil || got != source {
		t.Fatalf("source literal %q decoded to %q, %v", literal, got, err)
	}
}

func TestEgoLoginDetection(t *testing.T) {
	u, _ := url.Parse(egoTestLink)
	same := egoResult(t, map[string]any{"ok": true, "title": "需求", "text": strings.Repeat("正文", 20), "href": egoTestLink, "password": false, "bodyLength": 40})
	if _, err := decodeEgoResult([]byte(same), u); err != nil {
		t.Fatalf("normal page treated as failure: %v", err)
	}
	form := egoResult(t, map[string]any{"ok": true, "title": "登录", "text": strings.Repeat("请输入", 10), "href": egoTestLink, "password": true, "bodyLength": 30})
	if _, err := decodeEgoResult([]byte(form), u); err == nil || err.(*egoError).kind != egoLogin {
		t.Fatalf("password form not treated as login: %v", err)
	}
}

func TestCapabilitiesDetectEgo(t *testing.T) {
	fakeEgo(t, "", "0", "")
	if !cli.Detect().Ego {
		t.Fatal("ego-browser in PATH was not detected")
	}
	t.Setenv("PATH", t.TempDir())
	if cli.Detect().Ego {
		t.Fatal("detected ego-browser without the command")
	}
}

func TestEgoErrorPageStopsWithoutCallingCLI(t *testing.T) {
	result := egoResult(t, map[string]any{"ok": true, "title": "云效 项目协作 Projex",
		"text": "项目不存在或已经彻底删除", "href": egoTestLink, "password": false, "bodyLength": 80})
	bin, _ := fakeEgo(t, result, "0", "")
	marker := fakeClaude(t, bin, `{"ok":true,"title":"x","markdown":"x","reason":""}`)
	_, err := ReadDocument(t.Context(), "claude", egoTestLink, nil)
	if err == nil || !strings.Contains(err.Error(), "错误页") || !strings.Contains(err.Error(), "粘贴正文") {
		t.Fatalf("err = %v", err)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("CLI must be skipped when Ego Lite reports an error page")
	}
}

func TestDecodeEgoResultRejectsErrorPage(t *testing.T) {
	u, _ := url.Parse(egoTestLink)
	payload := egoResult(t, map[string]any{"ok": true, "title": "云效 项目协作 Projex",
		"text": "项目不存在或已经彻底删除", "href": egoTestLink, "password": false, "bodyLength": 80})
	_, err := decodeEgoResult([]byte(payload), u)
	if err == nil || err.(*egoError).kind != egoErrorPage {
		t.Fatalf("error page not rejected: %v", err)
	}
}
