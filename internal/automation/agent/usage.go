package agent

import (
	"context"
	"encoding/json"
	"regexp"
)

type Usage struct {
	Model  string `json:"model,omitempty"`
	Input  *int64 `json:"input,omitempty"`
	Output *int64 `json:"output,omitempty"`
	Total  *int64 `json:"total,omitempty"`
	Cached *int64 `json:"cached,omitempty"`
}

var modelLabel = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_./:+@\[\]-]{0,127}$`)

func ReportUsage(ctx context.Context, u Usage) bool {
	if !modelLabel.MatchString(u.Model) {
		u.Model = ""
	}
	if u.Input == nil && u.Output == nil && u.Total == nil && u.Cached == nil {
		return false
	}
	for _, value := range []*int64{u.Input, u.Output, u.Total, u.Cached} {
		if value != nil && (*value < 0 || *value > 1<<53-1) {
			return false
		}
	}
	Send(ctx, "model.usage", Payload{Usage: &u})
	return true
}

// JSON field presence is significant. A vendor that omits a counter did not
// report zero, and cached input can be included in another counter.
func ParsedUsage(raw []byte, model string) Usage {
	var row struct {
		Input      *int64 `json:"input_tokens"`
		Output     *int64 `json:"output_tokens"`
		Total      *int64 `json:"total_tokens"`
		Cached     *int64 `json:"cached_input_tokens"`
		Prompt     *int64 `json:"prompt_tokens"`
		Completion *int64 `json:"completion_tokens"`
		Details    struct {
			Cached *int64 `json:"cached_tokens"`
		} `json:"prompt_tokens_details"`
		CacheRead *int64 `json:"cache_read_input_tokens"`
	}
	if json.Unmarshal(raw, &row) != nil {
		return Usage{}
	}
	if row.Input == nil {
		row.Input = row.Prompt
	}
	if row.Output == nil {
		row.Output = row.Completion
	}
	if row.Cached == nil {
		row.Cached = row.Details.Cached
	}
	if row.Cached == nil {
		row.Cached = row.CacheRead
	}
	return Usage{Model: model, Input: row.Input, Output: row.Output, Total: row.Total, Cached: row.Cached}
}
