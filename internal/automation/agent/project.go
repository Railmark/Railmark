package agent

import (
	"encoding/json"
	"reflect"
	"regexp"
	"strings"

	"railmark/internal/automation/evidence"
	"railmark/lib/i18n"
)

var (
	programSyntax  = regexp.MustCompile(`(?m)(?:^|[ \t])(?:reply|question|questions|output|replacement|scope|modules|contracts|rollback|validation|environment|requirements|acceptance|mysqlChecks|results|defects|passed|finding|decision|cite|correction|task|probe|find|read|check|follow)\(\s*(?:"|\[|true|false)[^\n]*`)
	sensitiveExtra = regexp.MustCompile(`(?i)(?:sb_secret_|glpat-|xox[baprs]-|AIza|sk_|xai-|A(SIA|KIA)|ya29\.|npm_|hf_|pypi-|gh[oprsu]_|eyJ)[a-z0-9_.-]{6,}|(?:cookie|api[-_ ]?key|passphrase|access[-_ ]?key|private[-_ ]?key|client[-_ ]?secret|pwd|凭据|口令)["']?\s*[:=：]`)
	localPath      = regexp.MustCompile(`(?i)(?:[a-z]:[\\/]|\\\\|/(?:users|home|private|tmp|var|opt|etc|mnt|volumes|root|dev|documents and settings)/|~/)[^\s"'<>，。；]+(?: [^\s"'<>，。；]+)*`)
	code           = regexp.MustCompile("(?s:(?:```|~~~).*?(?:```|~~~|$))|(?im)^[ \t]*(?:diff --git |@@ |(?:package|import|export|class|const|let|var|func|function|def|public|private|use|typedef|#include)\\s+[a-zA-Z_$]|[a-zA-Z_$][a-zA-Z0-9_$]*\\s*[:=]\\s*[^\\n]+;|[<>]?[a-zA-Z_$]+\\([^\\n]*\\)\\s*[{;])[^\\n]*")
)

func ProjectText(text string) string {
	if sensitiveExtra.MatchString(text) || evidence.Sensitive(text) {
		return "内容含疑似凭据，已隐藏"
	}
	text = code.ReplaceAllString(text, "[源码已隐藏]")
	text = programSyntax.ReplaceAllString(text, "[源码已隐藏]")
	return evidence.ScrubHostPaths(localPath.ReplaceAllString(text, "<local-path>"))
}

func projectValue(value any) (any, error) {
	switch v := value.(type) {
	case string:
		return ProjectText(v), nil
	case []any:
		for i, item := range v {
			next, err := projectValue(item)
			if err != nil {
				return nil, err
			}
			v[i] = next
		}
	case map[string]any:
		for key, item := range v {
			if key != ProjectText(key) {
				return nil, i18n.New("云端字段名含敏感内容")
			}
			switch strings.ToLower(key) {
			case "thinking", "reasoning", "reasoning_content", "toolcalls", "tool_calls", "diffpreview", "delta", "source", "sourcecode", "credentials", "token", "apikey", "password", "authorization", "secret", "local_only", "localonly", "activity", "activityevents", "toolcallid":
				return nil, i18n.New("禁止同步本机执行明细或凭据")
			}
			if key == "visibility" && item == "local_only" || key == "type" && (item == "stream.delta" || item == "thinking.delta" || item == "tool.start" || item == "tool.update" || item == "tool.end") {
				return nil, i18n.New("禁止同步本机执行事件")
			}
			next, err := projectValue(item)
			if err != nil {
				return nil, err
			}
			v[key] = next
		}
	}
	return value, nil
}

func ProjectJSON(text string) (string, error) {
	var value any
	decoder := json.NewDecoder(strings.NewReader(text))
	decoder.UseNumber()
	if !json.Valid([]byte(text)) || decoder.Decode(&value) != nil {
		return "", i18n.New("云端投影格式错误")
	}
	value, err := projectValue(value)
	if err != nil {
		return "", err
	}
	data, err := json.Marshal(value)
	return string(data), err
}

func Project(ev AgentEvent) (AgentEvent, bool) {
	p := ev.Payload
	var safe Payload
	switch ev.Type {
	case "run.started", "run.completed", "run.canceled", "run.failed":
		safe = Payload{Stage: p.Stage, StageID: p.StageID, DurationMs: p.DurationMs, Reason: p.Reason}
	case "milestone.plan", "milestone.question", "milestone.summary":
		safe = Payload{Text: p.Text, Options: p.Options, OwnerActorID: p.OwnerActorID, UnverifiedItems: p.UnverifiedItems}
	case "doc.published":
		safe = Payload{DocID: p.DocID, DocKind: p.DocKind, Version: p.Version, Summary: p.Summary, Markdown: p.Markdown}
	case "gate.locked", "gate.unlocked":
		safe = Payload{GateID: p.GateID, Reason: p.Reason, UnresolvedItems: p.UnresolvedItems, DecidedBy: p.DecidedBy}
	default:
		return AgentEvent{}, false
	}
	ev.Visibility = VisibilityCloudMilestone
	ev.Payload = safe
	raw, _ := json.Marshal(ev)
	text, err := ProjectJSON(string(raw))
	if err != nil || json.Unmarshal([]byte(text), &ev) != nil {
		return AgentEvent{}, false
	}
	return ev, true
}

func (ev AgentEvent) PayloadChanged(original AgentEvent) bool {
	return !reflect.DeepEqual(ev.Payload, original.Payload)
}
