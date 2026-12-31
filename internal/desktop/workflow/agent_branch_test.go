package workflow

import (
	"context"
	"strings"
	"testing"
	"time"
)

func branchRequest(id string) AgentRequest {
	return AgentRequest{SpaceKey: "team", SessionID: "s", ActorID: id, RunID: id, Engine: "api:custom",
		ReadOnly: true, LocalLimit: 2, Prompt: "分析"}
}

func TestAgentReadOnlyRejectsTools(t *testing.T) {
	a := &Automation{}
	for _, mutate := range []func(*AgentRequest){
		func(r *AgentRequest) { r.Engine = "pi" },
		func(r *AgentRequest) { r.Targets = []WorkflowDeliveryRef{{}} },
		func(r *AgentRequest) { r.Copies = []AgentCopy{{}} },
		func(r *AgentRequest) { r.LocalLimit = 3 },
	} {
		req := branchRequest("1")
		mutate(&req)
		if _, err := a.readOnlyAgent(t.Context(), req, nil); err == nil || !strings.Contains(err.Error(), "只读分支") {
			t.Fatal(err)
		}
	}
}

func TestAgentReadOnlyIdempotent(t *testing.T) {
	a := &Automation{}
	req := branchRequest("1")
	count := 0
	run := func(context.Context) (string, error) {
		count++
		return "已核对", nil
	}
	_, err := a.branchRound(t.Context(), req, nil, run)
	checked(t, err)
	req.LookupOnly = true
	reply, err := a.branchRound(t.Context(), req, nil, run)
	if err != nil || reply != "已核对" || count != 1 {
		t.Fatal(reply, err, count)
	}
	req.Prompt = "修改"
	if _, err := a.branchRound(t.Context(), req, nil, run); err == nil || count != 1 {
		t.Fatal(err, count)
	}
	checked(t, a.FinishAgentTurn("team", "s", "1", "run.completed", ""))
	if _, err := a.branchRound(t.Context(), req, nil, run); err == nil || count != 1 {
		t.Fatal(err, count)
	}
}

func TestAgentReadOnlyCancelAndLimit(t *testing.T) {
	a := &Automation{}
	started := make(chan struct{}, 2)
	done := make(chan error, 2)
	run := func(ctx context.Context) (string, error) {
		started <- struct{}{}
		<-ctx.Done()
		return "", ctx.Err()
	}
	for _, id := range []string{"1", "2"} {
		go func() {
			_, err := a.branchRound(t.Context(), branchRequest(id), nil, run)
			done <- err
		}()
		select {
		case <-started:
		case <-time.After(time.Second):
			t.Fatal("branch did not start")
		}
	}
	third := branchRequest("3")
	third.SessionID = "other"
	if _, err := a.branchRound(t.Context(), third, nil, run); err == nil || !strings.Contains(err.Error(), "READ_ONLY_BUSY") {
		t.Fatal(err)
	}
	checked(t, a.AgentControl("team", "s", "1", "abort", ""))
	for range 2 {
		select {
		case err := <-done:
			if err == nil {
				t.Fatal("missing cancellation")
			}
		case <-time.After(time.Second):
			t.Fatal("branch not canceled")
		}
	}
}
