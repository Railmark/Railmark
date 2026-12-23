package document

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/lib/i18n"
)

const egoTimeout = 60 * time.Second

type egoFailure int

const (
	egoUnavailable egoFailure = iota // 没有 ego-browser 命令
	egoLaunch                        // Ego Lite 没能启动或连不上
	egoLogin                         // 页面要求登录
	egoEmpty                         // 打开了页面但没读到正文
	egoErrorPage                     // 打开了页面，但内容是 404 / 不存在等错误页
	egoFailed                        // 其他执行错误或超时
)

type egoError struct {
	kind    egoFailure
	message string
}

func (e *egoError) Error() string { return e.message }

var loginPath = regexp.MustCompile(`(?i)(^|[/._-])(login|signin|sign-in|passport|sso|oauth)([/._-]|$)`)

// egoScript runs inside ego-browser's Node runtime. Values are embedded as JSON literals,
// never interpolated through a shell, and the script always closes its own task space.
func egoScript(source, resultFile, spaceName string) string {
	literal := func(value string) string {
		data, _ := json.Marshal(value)
		return string(data)
	}
	return `const SOURCE = ` + literal(source) + `;
const RESULT = ` + literal(resultFile) + `;
const NAME = ` + literal(spaceName) + `;
const fs = await import("node:fs/promises");
const write = (value) => fs.writeFile(RESULT, JSON.stringify(value));
let task;
try {
  task = await taskSpace(NAME);
  const page = task.page("p1");
  await page.goto(SOURCE, { timeout: 30000, waitUntil: "domcontentloaded" });
  const collect = () => page.evaluate(() => {
    const textOf = (node) => (node?.innerText || "").trim();
    const parts = [textOf(document.body)];
    for (const frame of document.querySelectorAll("iframe")) {
      try {
        if (frame.contentDocument?.body) parts.push(textOf(frame.contentDocument.body));
      } catch {}
    }
    return parts.filter(Boolean).join("\n");
  });
  let last = -1, stable = 0;
  for (let i = 0; i < 60 && stable < 4; i++) {
    await page.waitForTimeout(500);
    const length = (await collect()).trim().length;
    stable = length > 200 && length === last ? stable + 1 : 0;
    last = length;
  }
  const content = await page.evaluate(() => {
    const textOf = (node) => (node?.innerText || "").trim();
    const selectors = [".aone-editor", "[class*=workitemDetailEditor]", "article", "main", "[role=main]"];
    const bestIn = (root) => {
      let best = "";
      if (!root) return best;
      for (const selector of selectors) {
        for (const node of root.querySelectorAll(selector)) {
          const text = textOf(node);
          if (text.length > best.length) best = text;
        }
      }
      return best;
    };
    let best = bestIn(document);
    let iframeText = "";
    for (const frame of document.querySelectorAll("iframe")) {
      try {
        const doc = frame.contentDocument;
        if (!doc) continue;
        const found = bestIn(doc);
        if (found.length > best.length) best = found;
        const body = textOf(doc.body);
        if (body.length > iframeText.length) iframeText = body;
      } catch {}
    }
    const body = textOf(document.body);
    const text = best.length >= 100 ? best : iframeText.length >= 100 ? iframeText : body;
    return {
      title: document.title.trim(), text, href: location.href,
      password: !!document.querySelector("input[type=password]"), bodyLength: text.length,
    };
  });
  await write({ ok: true, ...content });
} catch (error) {
  await write({ ok: false, error: String(error?.message || error).slice(0, 300) });
} finally {
  if (task) await task.finish({ keep: [] });
}
`
}

func readEgoDocument(ctx context.Context, u *url.URL) (Document, error) {
	home, _ := os.UserHomeDir()
	path := cli.FindCLI("ego-browser", home)
	if path == "" {
		return Document{}, &egoError{egoUnavailable, "未检测到 Ego Lite（ego-browser 命令）"}
	}
	state, err := os.MkdirTemp("", "railmark-ego-")
	if err != nil {
		return Document{}, &egoError{egoFailed, "无法创建临时目录"}
	}
	defer os.RemoveAll(state)
	resultFile := filepath.Join(state, "result.json")
	name := "Railmark 读取需求 " + time.Now().Format("0102-150405.000")
	runCtx, cancel := context.WithTimeout(ctx, egoTimeout)
	defer cancel()
	_, stderr, runErr := cli.CommandWithStderr(runCtx, path, state, cli.CLIEnv(home), strings.NewReader(egoScript(u.String(), resultFile, name)), "nodejs")
	if runCtx.Err() != nil {
		// 进程被中途结束时脚本来不及 finish，单独补一次关闭任务空间。
		closeEgoSpace(path, state, home, name)
		if ctx.Err() != nil {
			return Document{}, cli.OperationError(ctx, "读取链接")
		}
		return Document{}, &egoError{egoFailed, "Ego Lite 60 秒内没有读完页面"}
	}
	data, readErr := os.ReadFile(resultFile)
	if readErr != nil {
		var exit *exec.ExitError
		if errors.As(runErr, &exit) && exit.ExitCode() == 4 || strings.Contains(string(stderr), "Failed to start ego lite") {
			return Document{}, &egoError{egoLaunch, "Ego Lite 没能启动，请先打开 Ego Lite 再试"}
		}
		return Document{}, &egoError{egoFailed, "Ego Lite 执行失败，请确认 Ego Lite 已完成首次引导"}
	}
	return decodeEgoResult(data, u)
}

func closeEgoSpace(path, dir, home, name string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	data, _ := json.Marshal(name)
	script := "const task = await taskSpace(" + string(data) + ");\nawait task.finish({ keep: [] });\n"
	_, _ = cli.Command(ctx, path, dir, cli.CLIEnv(home), strings.NewReader(script), "nodejs")
}

func decodeEgoResult(data []byte, u *url.URL) (Document, error) {
	var result struct {
		OK         bool   `json:"ok"`
		Error      string `json:"error"`
		Title      string `json:"title"`
		Text       string `json:"text"`
		Href       string `json:"href"`
		Password   bool   `json:"password"`
		BodyLength int    `json:"bodyLength"`
	}
	if json.Unmarshal(data, &result) != nil {
		return Document{}, &egoError{egoFailed, "Ego Lite 返回的结果无法解析"}
	}
	if !result.OK {
		return Document{}, &egoError{egoFailed, "Ego Lite 没能打开页面"}
	}
	final, _ := url.Parse(result.Href)
	redirected := final != nil && final.Path != u.Path && loginPath.MatchString(final.Hostname()+final.Path)
	if redirected || result.Password && result.BodyLength < 2000 {
		return Document{}, &egoError{egoLogin, "Ego Lite 打开了页面，但需要登录，请先在 Ego Lite 里登录该网站后再试"}
	}
	text := strings.TrimSpace(result.Text)
	if isErrorPage(result.Title, text) {
		return Document{}, &egoError{egoErrorPage, errorPageMessage("ego")}
	}
	if len([]rune(text)) < 20 {
		return Document{}, &egoError{egoEmpty, "Ego Lite 打开了页面，但等了 30 秒仍没读到正文"}
	}
	if len(text) > cli.MaxDocument || len(result.Title) > 4096 {
		return Document{}, i18n.New("页面正文超过 512 KB，请粘贴本次需求相关的部分")
	}
	return Document{Title: result.Title, Markdown: text, SourceURL: u.String(), Via: "ego"}, nil
}
