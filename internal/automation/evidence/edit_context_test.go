package evidence

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
)

func TestCollaborationEditPrompt(t *testing.T) {
	req := Request{Title: "订单", Acceptance: "已签署条款"}
	for _, raw := range []string{
		`{"requirements":"需求页","plan":"新版方案","feedback":["改用游标","password=ignored","/Users/visitor/code"]}`,
		`{"collaboration":{"requirements":"需求页","plan":"新版方案","decisions":["改用游标","password=ignored","/Users/visitor/code"]},"feedback":"上游反馈"}`,
	} {
		prompt, err := EditPrompt(req, nil, nil, nil, raw)
		if err != nil {
			t.Fatal(err)
		}
		var env WorkflowEnvelope
		if err := json.Unmarshal([]byte(strings.TrimPrefix(prompt, Instructions)), &env); err != nil {
			t.Fatal(err)
		}
		c := env.Collaboration
		if c == nil || c.Requirements != "需求页" || c.Plan != "新版方案" || len(c.Decisions) != 3 || c.Decisions[0] != "改用游标" ||
			env.Evidence.Current.Acceptance != req.Acceptance || strings.Contains(prompt, "ignored") || strings.Contains(prompt, "visitor") {
			t.Fatalf("unexpected collaboration input: %s", prompt)
		}
		if strings.Contains(raw, "上游反馈") && env.Feedback != "上游反馈" {
			t.Fatal("lost workflow feedback")
		}
	}
	for _, raw := range []string{`{"feedback":{}}`, `{"collaboration":{"plan":"` + strings.Repeat("a", NodeBudget) + `"}}`} {
		if _, err := EditPrompt(req, nil, nil, nil, raw); err == nil {
			t.Fatal("invalid or oversized collaboration input accepted")
		}
	}
}

// Vitest passes actual desktop edit requests through the same Go boundary as the editor.
func TestCollaborationEditPromptBridge(t *testing.T) {
	raw := os.Getenv("RAILMARK_TEST_EDIT_CONTEXT")
	if raw == "" {
		t.Skip("called by collab-work-copy.test.ts")
	}
	var inputs []string
	if err := json.Unmarshal([]byte(raw), &inputs); err != nil {
		t.Fatal(err)
	}
	for i, input := range inputs {
		if i == 1 {
			var err error
			input, err = SanitizeCloudContext(input)
			if err != nil {
				t.Fatal(err)
			}
		}
		prompt, err := EditPrompt(Request{Title: "订单", Acceptance: "已签署条款"}, nil, nil, nil, input)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Println("EDIT_ENVELOPE", strings.TrimPrefix(prompt, Instructions))
	}
}
