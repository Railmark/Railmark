package document

import (
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"railmark/internal/testcli"
)

// Exercise the native argv and file paths without passing through Git Bash.
func TestMain(m *testing.M) {
	argsFile := os.Getenv("RAILMARK_TEST_CODEX_ARGS")
	if argsFile == "" || strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe") != "codex" {
		os.Exit(m.Run())
	}
	args := os.Args[1:]
	if err := os.WriteFile(argsFile, []byte(strings.Join(args, "\n")+"\n"), 0600); err != nil {
		os.Exit(2)
	}
	if _, err := io.Copy(io.Discard, os.Stdin); err != nil {
		os.Exit(3)
	}
	i := slices.Index(args, "--output-last-message")
	if i < 0 || i+1 >= len(args) {
		os.Exit(4)
	}
	result := []byte(`{"ok":true,"title":"云效需求","markdown":"需求正文","reason":""}`)
	if err := os.WriteFile(args[i+1], result, 0600); err != nil {
		os.Exit(5)
	}
	os.Exit(0)
}

func TestWebLinksAreNotLimitedToDingTalk(t *testing.T) {
	for _, link := range []string{
		"https://tctech-cn-shanghai.devops.aliyuncs.com/projex/project/abc/req/123",
		"http://intranet.example.org/wiki/page#section",
	} {
		if IsDingTalkLink(link) {
			t.Errorf("treated %s as a DingTalk link", link)
		}
		if _, err := webURL(link); err != nil {
			t.Errorf("rejected %s: %v", link, err)
		}
	}
	for _, link := range []string{"ftp://example.org/file", "file:///etc/hosts", "example.org/page", "https://user@example.org/"} {
		if _, err := webURL(link); err == nil {
			t.Errorf("accepted %s", link)
		}
	}
	if !IsDingTalkLink("https://alidocs.dingtalk.com/i/nodes/abc123") {
		t.Error("DingTalk link should still use DWS")
	}
}

func TestDecodeWebDocumentReportsFailureWithoutContent(t *testing.T) {
	source := "https://example.org/req/1"
	doc, err := decodeWebDocument([]byte(`{"ok":true,"title":"需求","markdown":"# 背景\n说明","reason":""}`), source)
	if err != nil || doc.Title != "需求" || doc.Markdown != "# 背景\n说明" || doc.SourceURL != source {
		t.Fatalf("document = %+v, %v", doc, err)
	}
	for _, out := range []string{
		`{"ok":false,"title":"","markdown":"","reason":"页面需要登录"}`,
		`{"ok":true,"title":"需求","markdown":"  ","reason":""}`,
		`not json`,
	} {
		if _, err := decodeWebDocument([]byte(out), source); err == nil {
			t.Errorf("%s: err = %v", out, err)
		}
	}
	if _, err := decodeWebDocument([]byte(`{"ok":false,"title":"","markdown":"","reason":"页面需要登录"}`), source); !strings.Contains(err.Error(), "页面需要登录") {
		t.Errorf("reason was not reported: %v", err)
	}
}

// 用假的 claude 校验读取链接时的参数：开放联网工具和用户 MCP 配置，且不开放命令行和文件工具。
func TestReadDocumentSendsOtherLinksToClaudeWithWebTools(t *testing.T) {
	bin := t.TempDir()
	argsFile := filepath.Join(t.TempDir(), "args")
	promptFile := filepath.Join(t.TempDir(), "prompt")
	claude := `#!/bin/sh
printf '%s\n' "$@" > '` + argsFile + `'
cat > '` + promptFile + `'
printf '%s' '{"type":"result","subtype":"success","is_error":false,"structured_output":{"ok":true,"title":"云效需求","markdown":"需求正文","reason":""}}'
`
	if err := testcli.Write(filepath.Join(bin, "claude"), []byte(claude)); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	// 隔离 HOME，避免找到真实的 ~/.local/bin/ego-browser。
	testcli.Home(t, t.TempDir())
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	link := "https://tctech-cn-shanghai.devops.aliyuncs.com/projex/project/abc/req/123"
	doc, err := ReadDocument(t.Context(), "claude", link, nil)
	if err != nil || doc.Title != "云效需求" || doc.Markdown != "需求正文" || doc.SourceURL != link || doc.Via != "claude" {
		t.Fatalf("document = %+v, %v", doc, err)
	}
	args, _ := os.ReadFile(argsFile)
	prompt, _ := os.ReadFile(promptFile)
	got := "\n" + string(args)
	for _, want := range []string{"\n--print\n", "\n--tools\nWebFetch,WebSearch\n", "\n--allowedTools\nWebFetch,WebSearch\n", "\n--permission-prompts\nnone\n", "\n--json-schema\n"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in args:\n%s", want, args)
		}
	}
	for _, unwanted := range []string{"--strict-mcp-config", "--safe-mode", "Bash", "Edit", "bypassPermissions"} {
		if strings.Contains(got, unwanted) {
			t.Errorf("unexpected %q in args:\n%s", unwanted, args)
		}
	}
	if !strings.Contains(string(prompt), link) || !strings.Contains(string(prompt), "浏览器类 MCP") || !strings.Contains(string(prompt), "不要编造") {
		t.Errorf("prompt does not ask the CLI to read the link with its tools:\n%s", prompt)
	}
}

func TestReadDocumentReportsCLIFailureForOtherLinks(t *testing.T) {
	bin := t.TempDir()
	claude := "#!/bin/sh\ncat >/dev/null\nprintf '%s' '{\"type\":\"result\",\"subtype\":\"success\",\"is_error\":false,\"structured_output\":{\"ok\":false,\"title\":\"\",\"markdown\":\"\",\"reason\":\"页面需要登录\"}}'\n"
	if err := testcli.Write(filepath.Join(bin, "claude"), []byte(claude)); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	// 隔离 HOME，避免找到真实的 ~/.local/bin/ego-browser。
	testcli.Home(t, t.TempDir())
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	_, err := ReadDocument(t.Context(), "claude", "https://example.org/req/1", nil)
	if err == nil || !strings.Contains(err.Error(), "页面需要登录") || !strings.Contains(err.Error(), "粘贴正文") ||
		!strings.Contains(err.Error(), "未检测到 Ego Lite") {
		t.Fatalf("err = %v", err)
	}
}

// 用假的 codex 校验读取链接时加载用户配置（MCP 服务器）、开启联网搜索，但仍关闭 shell。
func TestReadDocumentSendsOtherLinksToCodexWithUserTools(t *testing.T) {
	bin := t.TempDir()
	argsFile := filepath.Join(t.TempDir(), "args")
	t.Setenv("RAILMARK_TEST_CODEX_ARGS", argsFile)
	if err := testcli.InstallSelf(filepath.Join(bin, "codex")); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	// 隔离 HOME，避免找到真实的 ~/.local/bin/ego-browser。
	testcli.Home(t, t.TempDir())
	doc, err := ReadDocument(t.Context(), "codex", "https://example.org/req/1", nil)
	if err != nil || doc.Markdown != "需求正文" || doc.Via != "codex" {
		t.Fatalf("document = %+v, %v", doc, err)
	}
	args, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatal(err)
	}
	got := "\n" + string(args)
	for _, want := range []string{"\n-a\nnever\n", "\n--disable\nshell_tool\n", "\nweb_search=\"live\"\n", "\n--sandbox\nread-only\n", "\n--output-schema\n"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in args:\n%s", want, args)
		}
	}
	for _, unwanted := range []string{"--ignore-user-config", "web_search=\"disabled\"", "danger-full-access"} {
		if strings.Contains(got, unwanted) {
			t.Errorf("unexpected %q in args:\n%s", unwanted, args)
		}
	}
}

func TestDecodeWebDocumentRejectsErrorPage(t *testing.T) {
	source := "https://example.org/req/1"
	_, err := decodeWebDocument([]byte(`{"ok":true,"title":"云效 项目协作 Projex","markdown":"项目不存在或已经彻底删除","reason":""}`), source)
	if err == nil || !strings.Contains(err.Error(), "错误页") {
		t.Fatalf("error page not rejected: %v", err)
	}
}
