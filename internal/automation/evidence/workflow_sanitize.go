package evidence

import (
	"encoding/json"
	"strings"

	"railmark/lib/i18n"
)

const (
	maxTrimmedReportBytes = 1024
	trimmedReportSuffix   = "\n…（验证报告超长已截断，请在独立副本复核完整输出）"
)

func isCoreInputKind(kind string) bool {
	switch kind {
	case "contract", "changes", "tests":
		return true
	default:
		return false
	}
}

func orderInputs(inputs []WorkflowInput) []int {
	var primary, secondary []int
	for i, in := range inputs {
		if isCoreInputKind(in.Kind) {
			primary = append(primary, i)
		} else {
			secondary = append(secondary, i)
		}
	}
	return append(primary, secondary...)
}

func sanitizeText(s string) string {
	return SanitizeCloudText(s)
}

func sanitizeInput(in WorkflowInput) WorkflowInput {
	out := in
	if len(in.Contracts) > 0 {
		out.Contracts = make(map[string]string, len(in.Contracts))
		for k, v := range in.Contracts {
			out.Contracts[k] = sanitizeText(v)
		}
	}
	out.Items = make([]WorkflowInputItem, len(in.Items))
	for i, item := range in.Items {
		out.Items[i] = WorkflowInputItem{ID: item.ID, Text: sanitizeText(item.Text)}
	}
	return out
}

func sanitizeDelivery(d WorkflowDeliveryEvidence) WorkflowDeliveryEvidence {
	out := d
	if len(d.Verification) == 0 {
		return out
	}
	var obj map[string]any
	if json.Unmarshal(d.Verification, &obj) == nil && obj != nil {
		for _, field := range []string{"diff", "report"} {
			if v, ok := obj[field].(string); ok {
				obj[field] = sanitizeText(v)
			}
		}
		if b, err := json.Marshal(obj); err == nil {
			out.Verification = b
		}
		return out
	}
	var s string
	if json.Unmarshal(d.Verification, &s) == nil {
		if b, err := json.Marshal(sanitizeText(s)); err == nil {
			out.Verification = b
		}
	}
	return out
}

func trimHeadUTF8(s string, maxBytes int) (string, bool) {
	if len(s) <= maxBytes+len(trimmedReportSuffix) {
		return s, false
	}
	cut := 0
	for i := range s {
		if i > maxBytes {
			break
		}
		cut = i
	}
	return strings.TrimRight(s[:cut], "\r\n ") + trimmedReportSuffix, true
}

func trimDeliveryDiff(d WorkflowDeliveryEvidence, trimReport bool) (WorkflowDeliveryEvidence, bool) {
	var obj map[string]any
	if json.Unmarshal(d.Verification, &obj) != nil || obj == nil {
		return WorkflowDeliveryEvidence{}, false
	}
	modified := false
	if diff, ok := obj["diff"].(string); ok && len(diff) > len(trimmedDiffText) {
		obj["diff"] = trimmedDiffText
		modified = true
	}
	if trimReport {
		if report, ok := obj["report"].(string); ok {
			if trimmed, ok := trimHeadUTF8(report, maxTrimmedReportBytes); ok {
				obj["report"] = trimmed
				modified = true
			}
		}
	}
	if !modified {
		return WorkflowDeliveryEvidence{}, false
	}
	b, err := json.Marshal(obj)
	if err != nil {
		return WorkflowDeliveryEvidence{}, false
	}
	d.Verification = b
	return d, true
}

var cloudSkipKeys = map[string]bool{"id": true, "kind": true, "producer": true}

// BuildCloudWorkflowEnvelope enforces JSON validity, size cap, and secret redaction
// for desktop cloud spaces that have no local SQLite snapshot.
func BuildCloudWorkflowEnvelope(rawPayload string) (string, error) {
	return BuildCloudWorkflowEnvelopeWithEvidence(rawPayload, nil)
}

func isSafeRelativeFile(file string) bool {
	if file == "" || strings.HasPrefix(file, "/") || strings.Contains(file, "\\") || strings.Contains(file, ":") {
		return false
	}
	for part := range strings.SplitSeq(file, "/") {
		if part == "." || part == ".." || part == "" {
			return false
		}
	}
	return true
}

// A verified packet is the sole source of signed facts, code and requirements.
func BuildCloudWorkflowEnvelopeWithEvidence(raw string, packet *Packet) (string, error) {
	if len(raw) == 0 || len(raw) > MaxPayloadJSON {
		return "", i18n.New("编排输入超过安全上限")
	}
	var payload WorkflowNodePayload
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		return "", i18n.New("编排输入无效")
	}
	if packet == nil {
		var client struct{ Requirement *Request }
		if json.Unmarshal([]byte(raw), &client) != nil {
			return "", i18n.New("需求输入无效")
		}
		var r Request
		if client.Requirement != nil {
			r = *client.Requirement
		}
		p, overflow := Assemble(r, nil, nil, nil, false)
		if overflow {
			return "", i18n.New("需求超过证据预算")
		}
		packet = &p
	}
	return nodeEnvelope(payload, *packet, workflowLimit(payload.Intent))
}

// SanitizeCloudContext validates and redacts cloud coder context JSON before execution.
func SanitizeCloudContext(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) == 0 || len(trimmed) > 64<<10 || !json.Valid([]byte(trimmed)) {
		return "", i18n.New("编排资料无效或超过 64 KiB")
	}
	var doc map[string]any
	if json.Unmarshal([]byte(trimmed), &doc) != nil || doc == nil {
		return "", i18n.New("编排资料无效或超过 64 KiB")
	}
	for k, v := range doc {
		if k == "requirement" {
			doc[k] = redactRequirement(v)
		} else {
			doc[k] = redactValue(v, cloudSkipKeys)
		}
	}
	b, err := json.Marshal(doc)
	if err != nil || len(b) > 64<<10 {
		return "", i18n.New("编排资料无效或超过 64 KiB")
	}
	return string(b), nil
}

func redactRequirement(v any) any {
	m, ok := v.(map[string]any)
	if !ok {
		return redactValue(v, cloudSkipKeys)
	}
	out := make(map[string]any, len(m))
	for k, val := range m {
		switch k {
		case "title", "background", "scope", "implementation", "acceptance":
			if s, ok := val.(string); ok {
				out[k] = sanitizeText(s)
			} else {
				out[k] = val
			}
		case "children":
			if list, ok := val.([]any); ok {
				children := make([]any, len(list))
				for i, item := range list {
					children[i] = redactRequirement(item)
				}
				out[k] = children
			} else {
				out[k] = val
			}
		default:
			out[k] = val
		}
	}
	return out
}

func redactValue(v any, skipKeys map[string]bool) any {
	switch x := v.(type) {
	case string:
		return sanitizeText(x)
	case []any:
		out := make([]any, len(x))
		for i, item := range x {
			out[i] = redactValue(item, skipKeys)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, val := range x {
			if skipKeys[k] {
				out[k] = val
			} else {
				out[k] = redactValue(val, skipKeys)
			}
		}
		return out
	default:
		return v
	}
}
