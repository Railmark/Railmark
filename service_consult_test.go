package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/google/uuid"
	"railmark/internal/automation/consult"
	"railmark/internal/automation/direct"
	"railmark/internal/railmark"
	"railmark/internal/testcli"
)

func TestConsultLocalFiveMentions(t *testing.T) {
	ctx := t.Context()
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	defer d.spaces.close()
	startTestDesk(t, d)
	testcli.Home(t, d.spaces.dir)
	checked(t, testcli.InstallSelf(filepath.Join(d.spaces.dir, "codex")))
	t.Setenv("PATH", d.spaces.dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	capture := filepath.Join(d.spaces.dir, "stdin")
	t.Setenv("RAILMARK_CAPTURE", capture)
	roster := []map[string]any{}
	for i, role := range []string{"需求主持", "需求评审", "研发工程师", "测试工程师", "稳定性顾问"} {
		roster = append(roster, map[string]any{"id": i + 1, "enabled": true, "displayName": role, "kind": "bot",
			"botEngine": "codex", "botConfig": map[string]string{"modelOverride": "team-read-model"}})
	}
	data, _ := json.Marshal(map[string]any{"actors": roster, "squads": []string{}})
	store := d.current()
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
	a := &Automation{desk: d}
	call := func(bot int64) (consultReply, error) {
		raw, _ := json.Marshal(map[string]any{"spaceKey": d.spaces.profile.Key(1), "teamId": 1, "requirementId": reqID,
			"commentId": question, "botId": bot, "engine": "claude", "model": "injected", "prompt": "private repo path"})
		reply, err := a.ConsultLocal(ctx, string(raw))
		if err != nil {
			return consultReply{}, err
		}
		var r consultReply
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

func TestConsultNodeScope(t *testing.T) {
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	a := &Automation{desk: d}
	scope := `["profile","https://example.test:account:3",1]`
	d.spaces.cloudAuth = cloudSessionState{scope: scope, cloudTeamID: 3, endpoint: "https://example.test", accessToken: "mock", publishableKey: "mock"}
	path, err := a.devicePath(scope, 3, "team")
	checked(t, err)
	proof := strings.Repeat("1", 64)
	device := consultDevice{ID: uuid.NewString(), Secret: proof, Name: "Office", Credentials: consult.Credentials{"grok": "team-secret"}}
	body, _ := json.Marshal(device)
	checked(t, direct.WritePrivate(path, body))
	info, err := os.Stat(path)
	checked(t, err)
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatal(info.Mode())
	}
	status, err := a.nodeAction(t.Context(), consultBinding{GitScope: scope, TeamID: 3, Mode: "team", Action: "status"})
	checked(t, err)
	visible, _ := json.Marshal(status)
	if !strings.Contains(string(visible), device.ID) || strings.Contains(string(visible), "team-secret") || strings.Contains(string(visible), proof) {
		t.Fatal("unsafe status")
	}
	if _, err := a.pairedDevice(scope, 3, "personal"); err == nil {
		t.Fatal("scope leak")
	}
	if _, err := a.pairedDevice(scope, 2, "team"); err == nil {
		t.Fatal("cross-team")
	}
	if _, err := a.pairedDevice(strings.Replace(scope, "account", "other", 1), 3, "team"); err == nil {
		t.Fatal("cross-account")
	}
	d.spaces.cloudAuth.scope = strings.Replace(scope, ",1]", ",2]", 1)
	restored, err := a.pairedDevice(d.spaces.cloudAuth.scope, 3, "team")
	if err != nil || restored.ID != device.ID {
		t.Fatal("relogin failed", err)
	}
	d.spaces.cloudAuth.clear()
	if _, err := a.pairedDevice(scope, 3, "team"); err == nil {
		t.Fatal("signed out")
	}
}

type consultTransport func(*http.Request) (*http.Response, error)

func (f consultTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestConsultClaimReceipt(t *testing.T) {
	old := http.DefaultClient
	t.Cleanup(func() { http.DefaultClient = old })
	modelCalls := 0
	http.DefaultClient = &http.Client{Transport: consultTransport(func(r *http.Request) (*http.Response, error) {
		modelCalls++
		body, _ := io.ReadAll(r.Body)
		if r.URL.Host != "api.x.ai" || r.Header.Get("Authorization") != "Bearer dedicated-team" ||
			strings.Contains(string(body), `"tools"`) || !strings.Contains(string(body), `"model":"forced"`) {
			t.Fatal("wrong credentials/model/tools")
		}
		response := `data: {"id":"id","choices":[{"delta":{"role":"assistant","content":"只发送一次"},"finish_reason":"stop"}],"usage":{"total_tokens":11}}` + "\n\ndata: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	task := consultTask{JobID: uuid.NewString(), BotID: 5, Mode: "team", Engine: "grok", Model: "forced", Question: "如何去重"}
	env := consult.Environment{Team: consult.Credentials{"grok": "dedicated-team"}}
	state := "ok"
	var starts, finishes int
	rpc := func(ctx context.Context, op string, p map[string]any, out any) error {
		switch op {
		case "claim":
			if state == "idle" {
				return nil
			}
			*(out.(**consultTask)) = &task
		case "start":
			starts++
			if state == "expired" {
				return errors.New("expired")
			}
			*(out.(*bool)) = true
		case "finish":
			finishes++
			if state == "ok" {
				if p["started"] != true || p["tokens"] != int64(11) || p["answer"] != "只发送一次" || p["jobId"] != task.JobID || p["cost"] != nil {
					t.Fatal(p)
				}
				if finishes == 1 {
					return errors.New("lost ack")
				}
			} else if p["started"] != false || p["error"] != "configuration" {
				t.Fatal(p)
			}
			return json.Unmarshal([]byte(fmt.Sprintf(`{"id":%q}`, task.JobID)), out)
		default:
			t.Fatal(op)
		}
		return nil
	}
	run := func() (bool, error) { return executeClaim(t.Context(), "team", env, []string{"grok"}, rpc) }
	if ok, err := run(); !ok || err != nil || starts != 1 || modelCalls != 1 || finishes != 2 {
		t.Fatal("receipt lost", ok, err)
	}
	state = "idle"
	if ok, err := run(); ok || err != nil {
		t.Fatal("work while idle")
	}
	state = "expired"
	if ok, err := run(); ok || err == nil {
		t.Fatal("started an expired job")
	}
	task.Mode = "personal"
	if ok, err := run(); ok || err == nil {
		t.Fatal("cross-grant")
	}
	task.Mode = "team"
	task.Engine = "cursor"
	if ok, err := run(); !ok || err != nil || starts != 2 || modelCalls != 1 || finishes != 3 {
		t.Fatal("unavailable engine started")
	}
}
