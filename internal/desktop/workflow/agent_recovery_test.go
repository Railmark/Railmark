package workflow

import (
	"context"
	"testing"
	"time"
)

func TestAgentRecoveryPendingOnly(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "s", SessionID: "a", RunID: "r", ActorID: "1", Engine: "pi",
		ReplayKey: "key", ReplayData: "data", awaitCommit: true}
	_, err := a.agentRound(t.Context(), req, nil, func(context.Context) (string, error) { return "result", nil })
	checked(t, err)
	s := a.agents.get(req.SpaceKey, req.SessionID)
	if s.turn.replay.Reply != "result" || s.turn.replay.Key != "key" || s.turn.replay.Data != "data" {
		t.Fatal("pending reply lost")
	}
	checked(t, a.FinishAgentTurn(req.SpaceKey, req.SessionID, req.RunID, "run.completed", ""))
	if s.turn.replay.Reply != "" {
		t.Fatal("acknowledged reply still available")
	}
}

func TestExecutionLimitCoversOrdinaryAndReadonly(t *testing.T) {
	a := &Automation{}
	release, err := a.enterWorkflowLimit(t.Context(), 1)
	checked(t, err)
	defer release()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Millisecond)
	defer cancel()
	if _, err := a.enterWorkflowLimit(ctx, 2); err != context.DeadlineExceeded {
		t.Fatal("one-slot limit bypassed")
	}
}

func TestMultiRepositoryActorsKeepPrimaryTurn(t *testing.T) {
	a := &Automation{}
	order := WorkflowTarget{SpaceKey: "space", SessionID: "s", EventRunID: "r", EventActorID: "primary", Stage: "coder"}
	for _, actor := range []string{"first", "second"} {
		order.ActorID = actor
		_, err := a.agentRound(t.Context(), order.agentRequest(), nil, func(context.Context) (string, error) { return "edit", nil })
		checked(t, err)
	}
	req := AgentRequest{SpaceKey: "space", SessionID: "s", RunID: "r", ActorID: "primary", awaitCommit: true, ReplayKey: "key"}
	_, err := a.agentRound(t.Context(), req, nil, func(context.Context) (string, error) { return "summary", nil })
	checked(t, err)
	if a.agents.get("space", "s").turn.replay.Reply != "summary" {
		t.Fatal("not retained")
	}
	events := a.AgentEvents("space", "s", 0)
	if events[1].ActorID != "first" || events[3].ActorID != "second" {
		t.Fatal("subtasks lost executor identity")
	}
	checked(t, a.FinishAgentTurn("space", "s", "r", "run.completed", ""))
}
