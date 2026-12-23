package bot

import (
	"encoding/json"
	"strings"

	"railmark/lib/i18n"
)

const outputSchema = `{"type":"object","additionalProperties":false,"required":["items"],"properties":{"items":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["id","text"],"properties":{"id":{"type":"string"},"text":{"type":"string"}}}}}}`

type OutputItem struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

func parseOutput(raw []byte, required []string) (WorkflowReply, error) {
	var result struct{ Items []OutputItem }
	invalid := i18n.New("节点产物缺项、重复或超限，请重试")
	if len(raw) > 32768 || json.Unmarshal(raw, &result) != nil || len(result.Items) != len(required) || len(required) == 0 {
		return WorkflowReply{}, invalid
	}
	values := map[string]string{}
	for _, item := range result.Items {
		text := strings.TrimSpace(item.Text)
		if item.ID == "" || text == "" || values[item.ID] != "" {
			return WorkflowReply{}, invalid
		}
		values[item.ID] = text
	}
	r := WorkflowReply{Findings: []Finding{}}
	var lines []string
	for _, id := range required {
		if values[id] == "" {
			return WorkflowReply{}, invalid
		}
		r.Items = append(r.Items, OutputItem{ID: id, Text: values[id]})
		lines = append(lines, id+" · "+values[id])
		delete(values, id)
	}
	r.Output = strings.Join(lines, "\n")
	return r, nil
}
