package agent

import (
	"encoding/json"
	"regexp"
	"strings"
	"unicode/utf8"

	"railmark/lib/i18n"
)

const maxProgram = 64 << 10

var callSyntax = regexp.MustCompile(`^([a-zA-Z]+)\((.*)\);?$`)

type programCall struct {
	name string
	args []any
}

func invalidProgram() error {
	return i18n.New("Code Mode 调用或参数无效，请核对本轮输出格式")
}

func programCalls(text string, limit int) ([]programCall, error) {
	if len(text) > maxProgram || !utf8.ValidString(text) {
		return nil, invalidProgram()
	}
	var calls []programCall
	for line := range strings.SplitSeq(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		match := callSyntax.FindStringSubmatch(line)
		if len(calls) >= limit || match == nil {
			return nil, invalidProgram()
		}
		var args []any
		data := "[" + match[2] + "]"
		if json.Unmarshal([]byte(data), &args) != nil || !uniqueKeys(json.NewDecoder(strings.NewReader(data)), 0) {
			return nil, invalidProgram()
		}
		calls = append(calls, programCall{match[1], args})
	}
	if len(calls) == 0 {
		return nil, invalidProgram()
	}
	return calls, nil
}

// JSON objects must have a single unambiguous meaning for both the model
// and the host. Question conditions are the deepest supported objects.
func uniqueKeys(dec *json.Decoder, depth int) bool {
	token, err := dec.Token()
	if err != nil || depth > 5 {
		return false
	}
	if token != json.Delim('[') && token != json.Delim('{') {
		return true
	}
	keys := make(map[any]bool)
	for dec.More() {
		if token == json.Delim('{') {
			key, err := dec.Token()
			if err != nil || keys[key] {
				return false
			}
			keys[key] = true
		}
		if !uniqueKeys(dec, depth+1) {
			return false
		}
	}
	_, err = dec.Token()
	return err == nil
}

func programText(value any) bool {
	text, ok := value.(string)
	return ok && strings.TrimSpace(text) != ""
}

func programList(value any, allowEmptyCells bool) bool {
	items, ok := value.([]any)
	if !ok || len(items) > 100 {
		return false
	}
	for _, item := range items {
		if _, ok := item.(string); !ok || (!allowEmptyCells && !programText(item)) {
			return false
		}
	}
	return true
}

func validQuestions(value any) bool {
	rows, ok := value.([]any)
	if !ok || len(rows) == 0 || len(rows) > 100 {
		return false
	}
	for _, row := range rows {
		q, ok := row.(map[string]any)
		if !ok || !programText(q["id"]) || !programText(q["question"]) {
			return false
		}
		for name, field := range q {
			switch name {
			case "id", "question", "why", "topic":
				if !programText(field) {
					return false
				}
			case "options", "dependsOn":
				if !programList(field, false) {
					return false
				}
			case "multiple", "reconfirm":
				if _, ok := field.(bool); !ok {
					return false
				}
			case "when":
				when, ok := field.(map[string]any)
				if !ok || len(when) != 2 || !programText(when["id"]) || !programText(when["option"]) {
					return false
				}
			default:
				return false
			}
		}
	}
	return true
}
