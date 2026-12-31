package workflow

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"railmark/internal/automation/agent"
	"railmark/lib/i18n"
)

// A single turn can include several edits, verification and a structured reply.
// The editor's success alone does not complete the turn.
type agentTurn struct {
	replay  AgentReplay
	steps   int
	started time.Time
	stage   string
	ready   bool
	closed  bool
	blocked bool
}

// Each repository starts a new runner whose message and turn counters are local.
func (t *agentTurn) stepEmitter(run string, emit agent.Emit) agent.Emit {
	t.steps++
	id := run + "/step/" + strconv.Itoa(t.steps)
	return func(kind string, p agent.Payload) {
		if strings.HasPrefix(kind, "tool.") && p.ToolCallID == "" {
			p.ToolCallID = id
		}
		if p.MessageID != "" {
			p.MessageID = id + "/" + p.MessageID
		}
		if p.TurnID != "" {
			p.TurnID = id + "/" + p.TurnID
		}
		emit(kind, p)
	}
}

func (a *Automation) piControl(s *agentSession, emit agent.Emit) agent.ControlScope {
	return func() (<-chan agent.Control, func()) {
		commands := make(chan agent.Control, 1)
		done := make(chan struct{})
		a.agents.mu.Lock()
		s.commands, s.done = commands, done
		a.agents.mu.Unlock()
		emit("pi.control.ready", agent.Payload{})
		return commands, func() {
			a.agents.mu.Lock()
			s.commands, s.done = nil, nil
			close(done)
			a.agents.mu.Unlock()
			emit("pi.control.closed", agent.Payload{})
		}
	}
}

func structuredReply(text string) (string, error) {
	body := strings.TrimSpace(text)
	if strings.HasPrefix(body, "```") && strings.HasSuffix(body, "```") && len(body) >= 6 {
		body = strings.TrimSpace(body[3 : len(body)-3])
		if len(body) >= 4 && strings.EqualFold(body[:4], "json") {
			body = strings.TrimSpace(body[4:])
		}
	}
	var reply struct {
		Summary    string            `json:"summary"`
		Unverified []json.RawMessage `json:"unverifiedItems"`
	}
	if json.Unmarshal([]byte(body), &reply) != nil || strings.TrimSpace(reply.Summary) == "" || reply.Unverified == nil {
		return "", i18n.New("执行结果缺少摘要或未核对项")
	}
	return body, nil
}

func (s *agentSession) finish(emit agent.Emit, status, reason string) {
	if s.turn.closed {
		return
	}
	s.turn.closed = true
	s.turn.replay = AgentReplay{}
	s.turn.blocked = s.turn.blocked && status == "run.failed"
	s.completed = status == "run.completed"
	emit(status, agent.Payload{Stage: s.turn.stage, Reason: reason, DurationMs: time.Since(s.turn.started).Milliseconds()})
}

// FinishAgentTurn acknowledges the application result after parsing and saving
// the session. Only a successful structured model response may be completed.
func (a *Automation) FinishAgentTurn(spaceKey, sessionID, runID, status, reason string) error {
	a.agents.mu.Lock()
	defer a.agents.mu.Unlock()
	s := a.agents.sessions[spaceKey+"\x00"+sessionID]
	if s != nil && s.branches[runID] != nil {
		branch := s.branches[runID]
		if branch.cancel != nil || (status == "run.completed" && branch.result == "") {
			return i18n.Display(i18n.New("当前轮次已结束"))
		}
		branch.finish(s, status, agent.ProjectText(reason))
		delete(s.branches, runID)
		return nil
	}
	if s == nil || s.runID != runID || s.cancel != nil || s.turn.closed ||
		(status != "run.failed" && status != "run.canceled" && (status != "run.completed" || !s.turn.ready)) {
		return i18n.Display(i18n.New("当前轮次已结束"))
	}
	base := agent.AgentEvent{SessionID: sessionID, RunID: runID, Engine: s.engine, ActorID: s.actorID}
	s.finish(s.bus.Emitter(base, nil), status, agent.ProjectText(reason))
	return nil
}

func (a *Automation) completeAgentStep(ctx context.Context, s *agentSession, req AgentRequest, emit agent.Emit, result string, err error) (string, error) {
	if req.subtask {
		status := 0
		if err != nil || ctx.Err() != nil || (req.verification && result == "failed") {
			status = 1
		}
		emit("tool.end", agent.Payload{ToolName: req.Stage, Summary: result, ExitCode: &status})
	}
	if ctx.Err() == context.Canceled {
		s.finish(emit, "run.canceled", "")
		return "", i18n.New("已取消协作执行")
	}
	if ctx.Err() == context.DeadlineExceeded {
		err = i18n.New("协作执行超时，请重试")
	}
	if err != nil {
		reason := agent.ProjectText(err.Error())
		s.finish(emit, "run.failed", reason)
		return "", i18n.New(reason)
	}
	if req.verification && (result == "manual" || result == "failed") {
		s.turn.blocked = true
	}
	if !req.subtask {
		if req.awaitCommit && req.ReplayKey != "" && len(req.ReplayData) <= 128<<10 {
			s.turn.replay = AgentReplay{Key: req.ReplayKey, Reply: result, Data: req.ReplayData}
		}
		agent.Milestones(ctx, result)
		s.turn.ready = true
		if !req.awaitCommit {
			s.finish(emit, "run.completed", "")
		}
	}
	return result, nil
}
