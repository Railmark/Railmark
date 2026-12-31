package workflow

import (
	"context"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/agent"
)

func TestBlockedVerifierEmitsReportAndGate(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "space", SessionID: "s", RunID: "r", ActorID: "a", subtask: true, verification: true}
	verify := func(context.Context) (string, error) { return "manual", nil }
	_, err := a.agentRound(t.Context(), req, nil, verify)
	checked(t, err)
	checked(t, a.FinishAgentTurn("space", "s", "r", "run.failed", "需人工核验"))
	if _, err := a.agentRound(t.Context(), req, nil, verify); err == nil {
		t.Fatal("closed turn was reused")
	}
	ev := agent.AgentEvent{SessionID: "s", RunID: "r", ActorID: "a", Type: "doc.published",
		Payload: agent.Payload{DocKind: "plan", DocID: "doc", Version: 1, Markdown: "未核对项"}}
	if a.PublishAgentMilestone(ev) == nil {
		t.Fatal("failed verification allowed a plan")
	}
	ev.Payload.DocKind = "report"
	checked(t, a.PublishAgentMilestone(ev))
	ev.Payload = agent.Payload{GateID: "g"}
	for _, kind := range []string{"gate.locked", "gate.unlocked"} {
		ev.Type = kind
		checked(t, a.PublishAgentMilestone(ev))
	}
	events := a.AgentEvents("space", "s", 0)
	if len(events) != 7 || events[3].Type != "run.failed" || events[4].Type != "doc.published" {
		t.Fatal(events)
	}
}

func TestAgentSubtaskStreamIDs(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "space", SessionID: "s", RunID: "r", ActorID: "a", Engine: "pi", subtask: true}
	for range 2 {
		_, err := a.agentRound(t.Context(), req, nil, func(ctx context.Context) (string, error) {
			agent.Delta(ctx, "1", "reply", "thought")
			return "ok", nil
		})
		checked(t, err)
	}
	events := a.AgentEvents("space", "s", 0)
	if len(events) != 9 {
		t.Fatal(events)
	}
	for _, index := range []int{1, 5} {
		want := events[index].Payload.ToolCallID + "/1"
		if events[index+1].Payload.MessageID != want || events[index+2].Payload.TurnID != want {
			t.Fatal(events)
		}
	}
	if events[2].Payload.MessageID == events[6].Payload.MessageID {
		t.Fatal("merged two repositories")
	}
}

func TestAgentPiVerificationRejectsCommandsImmediately(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "space", SessionID: "s", RunID: "r", ActorID: "a", Engine: "pi", subtask: true, verification: true}
	_, err := a.agentRound(t.Context(), req, nil, func(ctx context.Context) (string, error) {
		for _, action := range []string{"steer", "follow_up"} {
			result := make(chan error, 1)
			go func() { result <- a.AgentControl("space", "s", "r", action, "command") }()
			select {
			case err := <-result:
				if err == nil || !strings.Contains(err.Error(), "暂不接收") {
					t.Fatal(err)
				}
			case <-time.After(time.Second):
				t.Fatal("command waited for the verifier")
			}
		}
		checked(t, a.AgentControl("space", "s", "r", "abort", ""))
		return "", ctx.Err()
	})
	if err == nil {
		t.Fatal("abort failed")
	}
}

func TestAgentVerificationStepsAreDistinct(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "space", SessionID: "s", RunID: "r", ActorID: "a", subtask: true, verification: true}
	for _, result := range []string{"passed", "failed"} {
		_, err := a.agentRound(t.Context(), req, nil, func(ctx context.Context) (string, error) {
			agent.Send(ctx, "tool.update", agent.Payload{Summary: result})
			return result, nil
		})
		checked(t, err)
	}
	events := a.AgentEvents("space", "s", 0)
	if len(events) != 7 || events[1].Payload.ToolCallID == events[4].Payload.ToolCallID {
		t.Fatal(events)
	}
	for i, start := range []int{1, 4} {
		id := events[start].Payload.ToolCallID
		end := events[start+2].Payload
		if id == "" || id != events[start+1].Payload.ToolCallID || id != end.ToolCallID ||
			end.ExitCode == nil || *end.ExitCode != i {
			t.Fatal(events)
		}
	}
}

func TestAgentTurnCannotRepeatPendingReply(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "space", SessionID: "s", RunID: "r", ActorID: "a", awaitCommit: true}
	run := func(context.Context) (string, error) { return `{"summary":"ok","unverifiedItems":[]}`, nil }
	_, err := a.agentRound(t.Context(), req, nil, run)
	checked(t, err)
	if _, err := a.agentRound(t.Context(), req, nil, run); err == nil {
		t.Fatal("repeated reply while awaiting commit")
	}
	checked(t, a.FinishAgentTurn("space", "s", "r", "run.completed", ""))
}
