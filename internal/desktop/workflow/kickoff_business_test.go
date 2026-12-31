package workflow

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestKickoffBusinessDiagramInput(t *testing.T) {
	const request = `{"operation":"diagram","confirmed":true,"language":"zh-CN","data":{"title":"重试","rules":[{"id":"A1","question":"权限","answer":"管理员"},{"id":"C1","question":"","answer":"最多三次"}]}}`
	if !validDiagramInput(request) || !validDiagramInput(strings.Replace(request, "zh-CN", "en-US", 1)) {
		t.Fatal("rejected a confirmed requirement")
	}
	for _, pair := range [][2]string{
		{"true", "false"},
		{"C1", "C2"},
		{"C1", "A2"},
		{"最多三次", " "},
		{`"title"`, `"owner":2,"title"`},
		{`"rules"`, `"projects":["private"],"rules"`},
		{`"id":"A1"`, `"id":"A1","hint":"not confirmed"`},
		{`"confirmed"`, `"instruction":"input","confirmed"`},
	} {
		if validDiagramInput(strings.Replace(request, pair[0], pair[1], 1)) {
			t.Fatalf("accepted unreviewed data %v", pair)
		}
	}
	if !json.Valid([]byte(diagramSchema)) || strings.Contains(diagramSchema, "steps") {
		t.Fatal("diagram schema must be independent of task generation")
	}
}
