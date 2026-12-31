package workflow

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
	"railmark/lib/i18n"
)

// Read-only turns never use a CLI, checkout or file tool. The desktop retains
// only pending replies, so reconnecting can recover them without another call.
type agentBranch struct {
	base    agent.AgentEvent
	started time.Time
	cancel  context.CancelFunc
	hash    [32]byte
	result  string
}

func (s *agentSession) branchActive() bool {
	for _, branch := range s.branches {
		if branch.cancel != nil {
			return true
		}
	}
	return false
}

func (b *agentBranch) finish(s *agentSession, status, reason string) {
	s.bus.Emitter(b.base, nil)(status, agent.Payload{Reason: reason, DurationMs: time.Since(b.started).Milliseconds()})
}

var branchSlots struct {
	sync.Mutex
	active int
	single int
}

func reserveBranch(limit int) bool {
	branchSlots.Lock()
	defer branchSlots.Unlock()
	if branchSlots.single != 0 || branchSlots.active >= limit {
		return false
	}
	branchSlots.active++
	if limit == 1 {
		branchSlots.single++
	}
	return true
}

func releaseBranch(limit int) {
	branchSlots.Lock()
	defer branchSlots.Unlock()
	branchSlots.active--
	if limit == 1 {
		branchSlots.single--
	}
}

func (a *Automation) readOnlyAgent(ctx context.Context, req AgentRequest, events *mygo.Channel[agent.AgentEvent]) (string, error) {
	if !req.ReadOnly || (req.Engine != "api:custom" && req.Engine != "api:grok") ||
		len(req.Targets) > 0 || len(req.Copies) > 0 || len(req.ReviewTargets) > 0 || (req.LocalLimit != 1 && req.LocalLimit != 2) ||
		(req.Model != "" && !cli.ModelName.MatchString(req.Model)) {
		return "", i18n.New("只读分支仅支持无仓库工具的直连 API")
	}
	return a.branchRound(ctx, req, events, func(ctx context.Context) (string, error) {
		text, err := req.runReply(ctx, agent.Files{}, func(ctx context.Context, prompt string, _ agent.Files) (string, error) {
			req.Prompt = prompt
			return a.dispatchEngine(ctx, req, agent.Files{}, func(ctx context.Context, req AgentRequest) (string, error) {
				path, err := directConfigPath()
				if err != nil {
					return "", err
				}
				provider, err := direct.ResolveProvider(path, req.Engine, req.Model)
				if err != nil {
					return "", err
				}
				if provider.Protocol != "openai" {
					return "", i18n.New("只读分支仅支持无仓库工具的直连 API")
				}
				agent.Started(ctx)
				return direct.ReadOnlyStream(ctx, provider, req.systemPrompt(), prompt)
			})
		})
		if err != nil {
			return "", err
		}
		return structuredReply(text)
	})
}

func (a *Automation) branchRound(ctx context.Context, req AgentRequest, events *mygo.Channel[agent.AgentEvent],
	run func(context.Context) (string, error)) (string, error) {
	lookup := req.LookupOnly
	req.LookupOnly = false
	lookupLimit := req.LocalLimit
	req.LocalLimit = 0
	raw, err := json.Marshal(req)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(raw)
	a.agents.mu.Lock()
	s := a.agents.get(req.SpaceKey, req.SessionID)
	if s.branches == nil {
		s.branches = map[string]*agentBranch{}
	}
	for id, b := range s.branches {
		if b.cancel == nil && time.Since(b.started) > 30*time.Minute {
			delete(s.branches, id)
		}
	}
	if b := s.branches[req.RunID]; b != nil {
		defer a.agents.mu.Unlock()
		if b.hash != hash {
			return "", i18n.New("[READ_ONLY_CHANGED] 只读分支输入已变化，请核对原轮次")
		}
		if b.cancel == nil && b.result != "" {
			return b.result, nil
		}
		return "", i18n.New("只读分支仍在执行，请核对原轮次")
	}
	if lookup {
		a.agents.mu.Unlock()
		return "", i18n.New("[READ_ONLY_MISSING] 原轮次结果不可用，请人工核对后重试")
	}
	if s.cancel != nil || len(s.branches) >= 6 || !reserveBranch(lookupLimit) {
		a.agents.mu.Unlock()
		return "", i18n.New("[READ_ONLY_BUSY] 本机并发已达上限")
	}
	defer releaseBranch(lookupLimit)
	ctx, cancel := context.WithTimeout(ctx, 12*time.Minute)
	defer cancel()
	base := agent.AgentEvent{SessionID: req.SessionID, RunID: req.RunID, ActorID: req.ActorID, Engine: req.Engine, Payload: agent.Payload{StageID: req.StageID}}
	b := &agentBranch{base: base, started: time.Now(), cancel: cancel, hash: hash}
	s.branches[req.RunID] = b
	a.agents.mu.Unlock()
	emit := s.bus.Emitter(base, func(ev agent.AgentEvent) {
		if events != nil && events.Send(ev) != nil {
			events = nil
		}
	})
	emit("run.started", agent.Payload{Stage: req.Stage, StageID: req.StageID})
	release, err := a.enterWorkflowLimit(ctx, lookupLimit)
	var result string
	if err == nil {
		defer release()
		result, err = run(agent.WithEmitter(ctx, emit))
	}
	a.agents.mu.Lock()
	defer a.agents.mu.Unlock()
	b.cancel = nil
	if ctx.Err() != nil {
		err = ctx.Err()
	}
	if err != nil || strings.TrimSpace(result) == "" {
		status := "run.failed"
		if ctx.Err() == context.Canceled {
			status = "run.canceled"
		}
		if err == nil {
			err = i18n.New("直连模型未返回正文")
		}
		b.finish(s, status, agent.ProjectText(err.Error()))
		delete(s.branches, req.RunID)
		return "", err
	}
	b.result = result
	return result, nil
}
