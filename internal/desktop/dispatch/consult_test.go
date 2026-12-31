package dispatch

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"runtime"
	"strings"
	"testing"

	"github.com/google/uuid"

	"railmark/internal/automation/consult"
	"railmark/internal/automation/direct"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/git"
)

func TestConsultNodeScope(t *testing.T) {
	d := desktop.NewDesk(t.TempDir())
	a := New(d, &git.New(d).Guard)
	scope := `["profile","https://example.test:account:3",1]`
	session := cloud.SessionRequest{GitScope: scope, CloudTeamID: 3, Endpoint: "https://example.test", AccessToken: "mock", PublishableKey: "mock"}
	d.Spaces.Cloud.Replace(session)
	path, err := a.devicePath(scope, 3, "team")
	desktoptest.Check(t, err)
	proof := strings.Repeat("1", 64)
	device := consultDevice{ID: uuid.NewString(), Secret: proof, Name: "Office", Credentials: consult.Credentials{"grok": "team-secret"}}
	body, _ := json.Marshal(device)
	desktoptest.Check(t, direct.WritePrivate(path, body))
	info, err := os.Stat(path)
	desktoptest.Check(t, err)
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatal(info.Mode())
	}
	status, err := a.nodeAction(t.Context(), consultBinding{GitScope: scope, TeamID: 3, Mode: "team", Action: "status"})
	desktoptest.Check(t, err)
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
	session.GitScope = strings.Replace(scope, ",1]", ",2]", 1)
	d.Spaces.Cloud.Replace(session)
	restored, err := a.pairedDevice(session.GitScope, 3, "team")
	if err != nil || restored.ID != device.ID {
		t.Fatal("relogin failed", err)
	}
	d.Spaces.Cloud.Clear()
	if _, err := a.pairedDevice(scope, 3, "team"); err == nil {
		t.Fatal("signed out")
	}
}

func TestConsultClaimReceipt(t *testing.T) {
	old := http.DefaultClient
	t.Cleanup(func() { http.DefaultClient = old })
	modelCalls := 0
	http.DefaultClient = &http.Client{Transport: desktoptest.Transport(func(r *http.Request) (*http.Response, error) {
		modelCalls++
		body, _ := io.ReadAll(r.Body)
		if r.URL.Host != "api.x.ai" || r.Header.Get("Authorization") != "Bearer dedicated-team" ||
			strings.Contains(string(body), `"tools"`) || !strings.Contains(string(body), `"model":"forced"`) {
			t.Fatal("wrong credentials/model/tools")
		}
		response := `data: {"id":"id","choices":[{"delta":{"role":"assistant","content":"只发送一次"},"finish_reason":"stop"}],"usage":{"total_tokens":11}}` + "\n\ndata: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	task := Task{JobID: uuid.NewString(), BotID: 5, Mode: "team", Engine: "grok", Model: "forced", Question: "如何去重"}
	env := consult.Environment{Team: consult.Credentials{"grok": "dedicated-team"}}
	state := "ok"
	var starts, finishes int
	rpc := func(ctx context.Context, op string, p map[string]any, out any) error {
		switch op {
		case "claim":
			if state == "idle" {
				return nil
			}
			*(out.(**Task)) = &task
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
