package evidence

import (
	"encoding/json"
	"strings"
)

// Collaboration is supplemental input. The signed packet owns scope and acceptance.
type EditCollaboration struct {
	Requirements string   `json:"requirements,omitempty"`
	Plan         string   `json:"plan,omitempty"`
	Decisions    []string `json:"decisions,omitempty"`
}

type editPayload struct {
	WorkflowNodePayload
	PreviousTest  string             `json:"previousTest"`
	Collaboration *EditCollaboration `json:"collaboration"`
	// Older local clients sent these fields at the top level with an array of replies.
	Requirements string          `json:"requirements"`
	Plan         string          `json:"plan"`
	Feedback     json.RawMessage `json:"feedback"`
}

func (node *editPayload) normalize() bool {
	c := node.Collaboration
	if c == nil {
		c = &EditCollaboration{Requirements: node.Requirements, Plan: node.Plan}
	}
	if len(node.Feedback) > 0 && json.Unmarshal(node.Feedback, &node.WorkflowNodePayload.Feedback) != nil {
		var replies []string
		if json.Unmarshal(node.Feedback, &replies) != nil {
			return false
		}
		c.Decisions = append(c.Decisions, replies...)
	}
	if c.Requirements == "" && c.Plan == "" && len(c.Decisions) == 0 {
		node.Collaboration = nil
		return true
	}
	c.Requirements = sanitizeEditText(c.Requirements)
	c.Plan = sanitizeEditText(c.Plan)
	for i, text := range c.Decisions {
		c.Decisions[i] = sanitizeEditText(text)
	}
	node.Collaboration = c
	return true
}

func sanitizeEditText(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = sanitizeText(line)
	}
	return strings.Join(lines, "\n")
}
