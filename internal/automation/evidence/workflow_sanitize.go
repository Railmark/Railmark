package evidence

import (
	"encoding/json"
	"errors"
	"strings"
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
	if Sensitive(s) {
		return redactedText
	}
	return s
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
			if v, ok := obj[field].(string); ok && Sensitive(v) {
				obj[field] = redactedText
			}
		}
		if b, err := json.Marshal(obj); err == nil {
			out.Verification = b
		}
		return out
	}
	var s string
	if json.Unmarshal(d.Verification, &s) == nil && Sensitive(s) {
		if b, err := json.Marshal(redactedText); err == nil {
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
	if len(rawPayload) == 0 || len(rawPayload) > 128<<10 || !json.Valid([]byte(rawPayload)) {
		return "", errors.New("编排输入无效或超过 128 KiB")
	}
	var doc map[string]any
	if json.Unmarshal([]byte(rawPayload), &doc) != nil || doc == nil {
		return "", errors.New("编排输入无效")
	}
	if reqVal, ok := doc["requirement"]; ok {
		doc["requirement"] = redactRequirement(reqVal)
	}
	for _, key := range []string{"decisions", "inputs", "feedback", "advice", "deliveries"} {
		if v, ok := doc[key]; ok {
			doc[key] = redactValue(v, cloudSkipKeys)
		}
	}
	b, err := json.Marshal(doc)
	if err != nil || len(b) > 128<<10 {
		return "", errors.New("编排输入超过 128 KiB")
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
