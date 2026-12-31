package workflow

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"

	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/dispatch"
	"railmark/internal/desktop/git"
	"railmark/internal/railmark"
	"railmark/internal/testcli"
)

func TestConsultLocalFiveMentions(t *testing.T) {
	ctx := t.Context()
	d := desktop.NewDesk(t.TempDir())
	defer d.Spaces.Close()
	desktoptest.Start(t, d)
	testcli.Home(t, d.Spaces.DataDir())
	checked(t, testcli.InstallSelf(filepath.Join(d.Spaces.DataDir(), "codex")))
	t.Setenv("PATH", d.Spaces.DataDir()+string(os.PathListSeparator)+os.Getenv("PATH"))
	capture := filepath.Join(d.Spaces.DataDir(), "stdin")
	t.Setenv("RAILMARK_CAPTURE", capture)
	roster := []map[string]any{}
	for i, role := range []string{"需求主持", "需求评审", "研发工程师", "测试工程师", "稳定性顾问"} {
		roster = append(roster, map[string]any{"id": i + 1, "enabled": true, "displayName": role, "kind": "bot",
			"botEngine": "codex", "botConfig": map[string]string{"modelOverride": "team-read-model"}})
	}
	data, _ := json.Marshal(map[string]any{"actors": roster, "squads": []string{}})
	store := d.Spaces.Current()
	_, err := store.ReadPlanning(ctx, string(data))
	checked(t, err)
	reqID, err := store.SaveRequirement(ctx, railmark.SaveRequirementInput{Title: "退款通知", State: "canceled", Acceptance: "重复回调只通知一次"})
	checked(t, err)
	root, question := uuid.NewString(), uuid.NewString()
	_, err = store.Discussion(ctx, reqID, fmt.Sprintf(`{"id":%q,"body":"需要讨论","anchor":[{"blockId":"block1","start":0,"text":"退款原文"}]}`, root))
	checked(t, err)
	_, err = store.Discussion(ctx, reqID, fmt.Sprintf(`{"id":%q,"replyTo":%q,"body":"请各位回答","botMentions":[1,2,3,4,5]}`, question, root))
	checked(t, err)
	before, err := store.Workspace(ctx)
	checked(t, err)
	a := New(git.New(d))
	call := func(bot int64) (dispatch.Reply, error) {
		raw, _ := json.Marshal(map[string]any{"spaceKey": d.Spaces.Key(1), "teamId": 1, "requirementId": reqID,
			"commentId": question, "botId": bot, "engine": "claude", "model": "injected", "prompt": "private repo path"})
		reply, err := a.ConsultLocal(ctx, string(raw))
		if err != nil {
			return dispatch.Reply{}, err
		}
		var r dispatch.Reply
		err = json.Unmarshal([]byte(reply), &r)
		return r, err
	}
	suggestions := []string{
		"确认受理、成功和失败三种状态的通知范围。",
		"补充重复回调和乱序回调的验收标准。",
		"按渠道退款单号和状态去重，避免重复发信。",
		"连续两次回调退款成功，用户只收到一条通知。",
		"监控重复回调率与通知延迟，保留重试记录。",
	}
	for i, actor := range roster {
		expected := suggestions[i]
		t.Setenv("RAILMARK_DRAFT_OUT", expected)
		answer, err := call(int64(i + 1))
		checked(t, err)
		if !answer.Started || answer.Body != expected || answer.Tokens != nil {
			t.Fatal(answer)
		}
		t.Logf("模拟 Codex · %s · %s", actor["displayName"], answer.Body)
		raw, err := os.ReadFile(capture)
		checked(t, err)
		for _, item := range []string{"需要讨论", "退款原文", "重复回调只通知一次", "请各位回答", fmt.Sprint(actor["displayName"])} {
			if !strings.Contains(string(raw), item) {
				t.Fatalf("missing %s: %s", item, raw)
			}
		}
		if strings.Contains(string(raw), "private repo path") {
			t.Fatal("renderer controlled prompt")
		}
		args, _ := os.ReadFile(capture + ".flags")
		if !strings.Contains(string(args), "team-read-model") || !strings.Contains(string(args), "--sandbox read-only") ||
			!strings.Contains(string(args), "--disable shell_tool") || strings.Contains(string(args), "injected") {
			t.Fatal(string(args))
		}
		again, err := call(int64(i + 1))
		checked(t, err)
		if again.Started || again.Body != expected {
			t.Fatal("replayed a prior question")
		}
	}
	if _, err := call(6); err == nil {
		t.Fatal("unmentioned bot accepted")
	}
	after, err := store.Workspace(ctx)
	checked(t, err)
	rows, err := store.Discussion(ctx, reqID, "")
	checked(t, err)
	if strings.Count(rows, `"authorKind":"bot"`) != 5 || strings.Count(rows, `"rootId":"`+root+`"`) != 7 ||
		after.Requirements[0].Revision != before.Requirements[0].Revision || after.Requirements[0].State != "canceled" {
		t.Fatal(rows)
	}
}
