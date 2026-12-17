package railmark

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestDiscussion(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "local.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款重试", State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	before, _ := s.Workspace(ctx)
	message := `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","body":"同意","authorName":"代签","mentions":[]}`
	for range 2 {
		if _, err = s.Discussion(ctx, id, message); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	rows, err := s.Discussion(ctx, id, "")
	var comments []map[string]any
	if err != nil || json.Unmarshal([]byte(rows), &comments) != nil || len(comments) != 1 || comments[0]["authorName"] != "本地记录" {
		t.Fatal(err, rows)
	}
	reply := `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab329","body":"回复","replyTo":"51bbad15-c3c5-4419-a7e0-1be297aab328"}`
	rows, err = s.Discussion(ctx, id, reply)
	if err != nil || json.Unmarshal([]byte(rows), &comments) != nil || len(comments) != 2 || comments[1]["rootId"] != comments[0]["id"] {
		t.Fatal(rows, err)
	}
	after, _ := s.Workspace(ctx)
	other, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "隔离", State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Discussion(ctx, other, reply); err == nil {
		t.Fatal("cross requirement reply")
	}
	if before.Requirements[0].Revision != after.Requirements[0].Revision {
		t.Fatal("comment changed revision")
	}
	if _, err = s.Discussion(ctx, id, `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","body":"重复"}`); err == nil {
		t.Fatal("key reused")
	}
}
