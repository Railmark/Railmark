//go:build desktopintegration

package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"
	"time"

	"railmark/internal/automation/agent"
	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/railmark"
)

// Explicit opt-in. Uses the user's logged-in Codex CLI, a fresh desktop profile,
// and a synthetic text task. No repository, registered tool, or cloud workspace.
func TestKickoffLive(t *testing.T) {
	if os.Getenv("RAILMARK_LIVE_KICKOFF") != "1" {
		t.Skip("requires an authenticated Codex CLI and model quota")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 12*time.Minute)
	defer cancel()
	d := desktop.NewDesk(t.TempDir())
	defer d.Spaces.Close()
	desktoptest.Start(t, d)
	key := d.Spaces.Key(1)
	if err := d.SelectSpace(1, key); err != nil {
		t.Fatal(err)
	}
	_, err := d.Spaces.Current().ReadPlanning(ctx, `{"actors":[{"id":1,"kind":"human","displayName":"QA","enabled":true}],"squads":[]}`)
	if err != nil {
		t.Fatal(err)
	}
	trace := &kickoffTrace{t: t, key: key}
	runScriptWithHandler(t, ctx, d, trace.handle, "tests/browser/kickoff-live.mjs", key)
	if trace.saves != 1 || trace.runs != 1 || !trace.completed {
		t.Fatalf("save=%d bot=%d completed=%v", trace.saves, trace.runs, trace.completed)
	}
}

type kickoffTrace struct {
	t                  *testing.T
	key                string
	saves, runs, turns int
	completed          bool
	session            string
}

func (s *kickoffTrace) handle(ctx context.Context, a *Automation, method string, args []json.RawMessage) (any, error) {
	d := a.desk
	str := func(i int) string { var v string; _ = json.Unmarshal(args[i], &v); return v }
	id := func(i int) int64 { var v int64; _ = json.Unmarshal(args[i], &v); return v }
	invalid := errors.New("live fixture: unexpected request")
	switch method {
	case "Desk.Workspace":
		return d.Workspace(ctx)
	case "Desk.SaveKickoff":
		var input railmark.SaveRequirementInput
		if json.Unmarshal(args[4], &input) != nil || len(input.Projects) > 0 || input.ID != 0 || s.saves != 0 {
			return nil, invalid
		}
		s.saves++
		return d.SaveKickoff(ctx, id(0), str(1), str(2), str(3), input)
	case "Automation.DetectBotRunners":
		return a.DetectBotRunners(), nil
	case "Automation.DirectProviders":
		// This fixture only exercises Codex, never configured API endpoints.
		return []any{}, nil
	case "Automation.KickoffTurn":
		var request struct{ Operation string }
		if str(1) != "" {
			if err := json.Unmarshal([]byte(str(2)), &request); err != nil {
				return nil, err
			}
		} else {
			request.Operation = "bind"
		}
		if str(0) != "codex" || s.turns >= 7 || s.saves != 0 {
			return nil, invalid
		}
		s.turns++
		start := time.Now()
		s.t.Logf("Codex: %s", request.Operation)
		result, err := a.KickoffTurn(ctx, "codex", str(1), str(2))
		s.t.Logf("%s duration=%s ok=%t", request.Operation, time.Since(start).Round(time.Millisecond), err == nil)
		return result, err
	case "Automation.WorkflowRecord":
		return a.WorkflowRecord(ctx, str(0), str(1), id(2), str(3), str(4))
	case "Automation.CollabLedger":
		return a.CollabLedger(ctx, str(0), id(1), str(2))
	case "Automation.RunAgent":
		var req AgentRequest
		if json.Unmarshal(args[0], &req) != nil || s.saves != 1 || s.runs != 0 || req.Mode != "local" || req.SpaceKey != s.key || req.Engine != "codex" ||
			len(req.Copies)+len(req.Targets)+len(req.ReviewTargets) > 0 || req.CapabilityGrant != "" {
			return nil, invalid
		}
		s.session = req.SessionID
		s.runs++
		start := time.Now()
		s.t.Log("dispatch scoped Codex Bot")
		response, err := a.RunAgent(ctx, req, nil)
		s.t.Logf("Bot duration=%s ok=%t", time.Since(start).Round(time.Millisecond), err == nil)
		return response, err
	case "Automation.FinishAgentTurn":
		if err := a.FinishAgentTurn(str(0), str(1), str(2), str(3), str(4)); err != nil {
			return nil, err
		}
		s.completed = str(3) == "run.completed"
		return nil, nil
	case "Automation.PublishAgentMilestone":
		var ev agent.AgentEvent
		if err := json.Unmarshal(args[0], &ev); err != nil {
			return nil, err
		}
		return nil, a.PublishAgentMilestone(ev)
	case "KickoffTest.Receipt":
		var invoked, complete int
		for _, ev := range a.AgentEvents(s.key, s.session, 0) {
			switch ev.Type {
			case "model.invoked":
				invoked++
			case "run.completed":
				complete++
			}
		}
		return map[string]int{"saves": s.saves, "runs": s.runs, "invoked": invoked, "completed": complete}, nil
	default:
		s.t.Log("unhandled:", method)
		return nil, invalid
	}
}
