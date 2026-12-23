package document

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/lib/i18n"
)

var dingHost = regexp.MustCompile(`^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?alidocs\.dingtalk\.com$`)
var dingNode = regexp.MustCompile(`^/i/nodes/[a-zA-Z0-9]+/?$`)

// Document is reviewed locally before its text is sent to the chosen model.
type Document struct {
	Title     string `json:"title"`
	Markdown  string `json:"markdown"`
	SourceURL string `json:"sourceUrl"`
	Via       string `json:"via"` // dws、ego、codex 或 claude
}

func dingTalkURL(value string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(value))
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || !dingHost.MatchString(strings.ToLower(u.Hostname())) {
		return nil, i18n.New("请输入 https://alidocs.dingtalk.com 的钉钉文档链接")
	}
	if !dingNode.MatchString(u.Path) && !((u.Path == "/document/edit" || u.Path == "/document/preview") && u.Query().Get("dentryKey") != "") {
		return nil, i18n.New("请复制钉钉在线文档的完整链接")
	}
	u.Fragment = ""
	return u, nil
}

// IsDingTalkLink reports whether the link is read through DingTalk DWS instead of the chosen CLI.
func IsDingTalkLink(source string) bool {
	u, err := url.Parse(strings.TrimSpace(source))
	return err == nil && dingHost.MatchString(strings.ToLower(u.Hostname()))
}

// ReadDocument reads DingTalk documents with DWS. Other http(s) links are opened in Ego Lite
// first, then handed to the chosen CLI, which can only read public pages.
func ReadDocument(ctx context.Context, provider, source string, progress func(string)) (Document, error) {
	if progress == nil {
		progress = func(string) {}
	}
	if !IsDingTalkLink(source) {
		u, err := webURL(source)
		if err != nil {
			return Document{}, err
		}
		return readLinkDocument(ctx, provider, u, progress)
	}
	progress(i18n.Text("正在读取钉钉文档…"))
	u, err := dingTalkURL(source)
	if err != nil {
		return Document{}, err
	}
	home, _ := os.UserHomeDir()
	path := cli.FindCLI("dws", home)
	if path == "" {
		return Document{}, i18n.New("未找到钉钉 DWS。安装并登录后重试，或直接粘贴文档正文")
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	env := cli.WithEnv(cli.CLIEnv(home), "DWS_NO_UPDATE_CHECK", "1")
	out, err := cli.Command(ctx, path, home, env, nil, "doc", "+fetch", "--node", u.String(), "--format", "json")
	if ctx.Err() != nil {
		return Document{}, cli.OperationError(ctx, "读取钉钉文档")
	}
	if err != nil {
		return Document{}, i18n.New("钉钉读取失败。请检查 dws auth status、当前组织和文档查看权限，或粘贴正文")
	}
	return decodeDocument(out, u.String())
}

func decodeDocument(out []byte, source string) (Document, error) {
	var response struct {
		OK   bool `json:"ok"`
		Data struct {
			Complete bool `json:"complete"`
			Content  struct {
				Success  *bool  `json:"success"`
				Title    string `json:"title"`
				Markdown string `json:"markdown"`
			} `json:"content"`
		} `json:"data"`
	}
	if err := json.Unmarshal(out, &response); err != nil || !response.OK || !response.Data.Complete {
		return Document{}, i18n.New("DWS 没有返回完整文档，请更新 DWS 或粘贴正文")
	}
	content := response.Data.Content
	if content.Success != nil && !*content.Success || strings.TrimSpace(content.Markdown) == "" {
		return Document{}, i18n.New("钉钉文档没有可读取的 Markdown 正文")
	}
	if len(content.Markdown) > cli.MaxDocument {
		return Document{}, i18n.New("文档正文超过 512 KB，请粘贴本次需求相关的部分")
	}
	return Document{Title: content.Title, Markdown: content.Markdown, SourceURL: source, Via: "dws"}, nil
}

func readLinkDocument(ctx context.Context, provider string, u *url.URL, progress func(string)) (Document, error) {
	progress(i18n.Text("正在用 Ego Lite 打开链接…"))
	doc, err := readEgoDocument(ctx, u)
	var ego *egoError
	if err == nil || !errors.As(err, &ego) {
		return doc, err
	}
	if ego.kind == egoLogin || ego.kind == egoErrorPage {
		// 登录页和错误页再交给 CLI 也读不到正文，只会多等一轮或把错误页当成成功。
		return Document{}, i18n.Errorf("%s。可以复制页面正文，改用「粘贴正文」", i18n.Label(ego.message))
	}
	label := providerLabels[provider]
	if label == "" {
		label = "CLI"
	}
	progress(i18n.Text("Ego Lite 没读到，正在让 %s 读取公开网页…", label))
	doc, err = readWebDocument(ctx, provider, u)
	if err == nil || ctx.Err() != nil {
		return doc, err
	}
	return Document{}, i18n.Errorf("没读到链接正文。Ego Lite：%s；%s（仅公开网页）：%s。可以复制正文改用「粘贴正文」，或到「网页读取」设置检查 Ego Lite",
		i18n.Label(ego.message), label, i18n.TrimError(err, "。"))
}
