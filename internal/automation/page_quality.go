package automation

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

// errorTitle matches page titles that are HTTP or site error pages, not ordinary requirement titles.
var errorTitle = regexp.MustCompile(`(?i)(^|[\s|·\-/])(404|403|401|500|502|503|not\s*found|access\s*denied|forbidden|unauthorized|internal\s*(server\s*)?error)([\s|·\-/]|$)`)

// errorBody matches landing-page copy for missing, deleted, or forbidden resources.
var errorBody = regexp.MustCompile(`(?i)(页面不存在|项目不存在|已经彻底删除|没有权限|无权访问|无权查看|无法访问|未找到该页面|页面未找到|文档不存在|链接无效|page\s*not\s*found|does\s*not\s*exist|access\s*denied|internal\s*(server\s*)?error)`)

// shellTitle matches product chrome titles that appear when the work item itself did not load.
var shellTitle = regexp.MustCompile(`(?i)^(云效(\s*项目协作)?(\s*Projex)?|Projex|钉钉文档|Aliyun|阿里云)$`)

// errorPageHead is the opening stretch checked on long pages, so chrome-heavy 404s are still caught
// without flagging a long requirement that happens to mention an error phrase later on.
const errorPageHead = 400
const errorPageLimit = 800

// thinPageLimit is the maximum body length for a product-shell title to be treated as an empty/error page.
const thinPageLimit = 200

func isErrorPage(title, text string) bool {
	title = strings.TrimSpace(title)
	text = strings.TrimSpace(text)
	if title != "" && errorTitle.MatchString(title) {
		return true
	}
	if errorBody.MatchString(text) {
		if utf8.RuneCountInString(text) < errorPageLimit {
			return true
		}
		head := []rune(text)
		if len(head) > errorPageHead {
			head = head[:errorPageHead]
		}
		if errorBody.MatchString(string(head)) {
			return true
		}
	}
	// Product chrome with only a short nav/shell body is not a requirement document.
	if shellTitle.MatchString(title) && utf8.RuneCountInString(text) < thinPageLimit {
		return true
	}
	return false
}

func errorPageMessage(via string) string {
	if via == "ego" {
		return "Ego Lite 打开了页面，但没有读到需求正文（页面可能是错误页、空白页或只有导航）。请确认链接是否正确，或先在 Ego Lite 里打开看一下"
	}
	return "读到的页面是错误页或没有需求正文（如 404、项目不存在或只有导航）"
}
