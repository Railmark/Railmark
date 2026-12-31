package workflow

import (
	"context"
	"time"

	"railmark/lib/i18n"
)

// Pending replies live in the original process. A recovery cannot dispatch a model.
type AgentReplay struct {
	Key   string `json:"key"`
	Reply string `json:"reply"`
	Data  string `json:"data"`
}

func (a *Automation) RecoverAgent(ctx context.Context, req AgentRequest) (AgentReplay, error) {
	var empty AgentReplay
	_, stop, err := a.agentScope(ctx, req)
	if err != nil {
		return empty, i18n.Display(err)
	}
	defer stop()
	a.agents.mu.Lock()
	defer a.agents.mu.Unlock()
	s := a.agents.sessions[req.SpaceKey+"\x00"+req.SessionID]
	if s == nil || s.runID != req.RunID || s.actorID != req.ActorID || s.engine != req.Engine ||
		s.turn.closed || time.Since(s.turn.started) > 30*time.Minute {
		return empty, nil
	}
	if s.cancel != nil {
		return empty, i18n.Display(i18n.New("当前协作已有执行中的轮次"))
	}
	if !s.turn.ready || s.turn.replay.Key == "" {
		return empty, nil
	}
	if s.turn.replay.Key != req.ReplayKey {
		return empty, i18n.Display(i18n.New("上轮输入已变化，请重新核对"))
	}
	return s.turn.replay, nil
}
