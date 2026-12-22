package evidence

import (
	"fmt"
	"regexp"
	"strings"
)

// A verified line is static evidence, never proof of runtime behavior. Compare
// only explicit extra retry counts with a single, unambiguous integer literal.
var extraRetries = regexp.MustCompile(`额外(?:手动)?重试\s*([0-9]{1,4})\s*次`)
var literal = regexp.MustCompile(`(?:\breturn\s+|(?:=|:=)\s*)([0-9]{1,4})\s*;?\s*\}?\s*$`)

func difference(decisions []Item, l Location) string {
	name := strings.ToLower(l.Symbol)
	if l.Calls != "" || (!strings.Contains(name, "retry") && !strings.Contains(name, "retries")) ||
		strings.Contains(name, "auto") || strings.Contains(name, "delay") || strings.Contains(name, "time") {
		return ""
	}
	m := literal.FindStringSubmatch(l.LineText)
	if m == nil {
		return ""
	}
	for _, decision := range decisions {
		if !strings.Contains(decision.Question+decision.Answer, "退款") || !strings.Contains(name, "refund") {
			continue
		}
		counts := extraRetries.FindAllStringSubmatch(decision.Answer, 2)
		if len(counts) == 1 && counts[0][1] != m[1] {
			file := l.File
			if l.Project != "" {
				file = l.Project + "/" + file
			}
			return fmt.Sprintf("实现差异待核对：%s:%d 的 %s 字面值为 %s，问题 %s 确认的额外次数为 %s。核对适用范围及是否含首次，不据此更改验收。", file, l.Line, l.Symbol, m[1], decision.ID, counts[0][1])
		}
	}
	return ""
}
