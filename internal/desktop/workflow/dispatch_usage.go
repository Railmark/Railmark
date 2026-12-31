package workflow

import (
	"context"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/workspace"
	"railmark/internal/desktop/dispatch"
	"railmark/lib/i18n"
)

type usageRPC func(context.Context, string, string, map[string]any, any) error
type engineCall func(context.Context, AgentRequest) (string, error)
type effectivePolicy struct{ Mode, Engine, Model, Version string }

// Charge only a new model invocation. Cached branch lookups, worktree checks
// and permission denials never go through this boundary.
func (a *Automation) dispatchEngine(ctx context.Context, req AgentRequest, files agent.Files, normal engineCall) (string, error) {
	if req.Mode != "cloud" {
		return normal(ctx, req)
	}
	rpc := func(c context.Context, mode, op string, p map[string]any, out any) error {
		return a.dispatch.RPC(c, req.GitScope, req.CloudTeamID, mode, op, p, out)
	}
	return meteredEngine(ctx, req, rpc, normal, func(c context.Context, r AgentRequest) (string, error) {
		return a.runTeamEngine(c, r, files)
	})
}

func meteredEngine(ctx context.Context, req AgentRequest, rpc usageRPC, normal, team engineCall) (string, error) {
	bot, err := strconv.ParseInt(req.ActorID, 10, 64)
	if err != nil || bot < 1 || req.CloudTeamID < 1 || req.GitScope == "" || req.RequirementID < 1 {
		return "", changed
	}
	var pol *effectivePolicy
	if err = rpc(ctx, "", "lookup", map[string]any{"botId": bot}, &pol); err != nil {
		return "", err
	}
	// Existing workflows continue to use the member's own desktop until
	// the administrator explicitly associates the Bot with a dispatch policy.
	if pol == nil {
		return normal(ctx, req)
	}
	if pol.Engine != strings.TrimPrefix(req.Engine, "api:") || pol.Model == "" || pol.Version == "" ||
		(pol.Mode != "personal" && pol.Mode != "team") {
		return "", i18n.New("Bot 授权已变更，请重新核对")
	}
	req.Model = pol.Model
	var mu sync.Mutex
	var total int64
	var started, known, active bool
	var task dispatch.Task
	tracked, fees := agent.WithFeeReceipt(ctx, "")
	tracked = agent.WithStart(tracked, func() { mu.Lock(); started = true; mu.Unlock() })
	tracked = agent.WithEmitter(tracked, func(kind string, p agent.Payload) {
		agent.Send(ctx, kind, p)
		if u := p.Usage; kind == "model.usage" && u != nil {
			mu.Lock()
			if u.Total != nil {
				total += *u.Total
				known = true
			} else if u.Input != nil && u.Output != nil {
				total += *u.Input + *u.Output
				known = true
			}
			mu.Unlock()
		}
	})
	begin := func() error {
		job := uuid.NewString()
		var next dispatch.Task
		if err := rpc(ctx, pol.Mode, "reserve", map[string]any{"jobId": job, "botId": bot, "mode": pol.Mode, "version": pol.Version,
			"engine": pol.Engine, "model": pol.Model, "requirementId": req.RequirementID, "sessionId": req.SessionID}, &next); err != nil {
			return err
		}
		if next.JobID != job || next.BotID != bot || next.Engine != pol.Engine || next.Model != pol.Model || next.Mode != pol.Mode {
			return changed
		}
		var ok bool
		if err := rpc(ctx, pol.Mode, "start", map[string]any{"jobId": job}, &ok); err != nil {
			return err
		}
		if !ok {
			return i18n.New("执行授权已过期，请核对设备与额度")
		}
		task, active = next, true
		fees.Reset(task.Currency)
		mu.Lock()
		total, known, started = 0, false, false
		mu.Unlock()
		return nil
	}
	end := func(runErr error, more bool) error {
		if !active {
			return nil
		}
		active = false
		mu.Lock()
		receipt := map[string]any{"jobId": task.JobID, "started": started || runErr == nil}
		if known {
			receipt["tokens"] = total
		}
		mu.Unlock()
		if runErr != nil {
			receipt["error"] = "failed"
		}
		fee := fees.Amount()
		if task.Meter == "amount" && fee != nil && runErr == nil {
			receipt["cost"] = *fee
		}
		if err := finishInvocation(ctx, rpc, task, receipt, runErr == nil); err != nil {
			return err
		}
		if more && task.Meter == "amount" && (fee == nil || task.MaxCost <= 0 || *fee > task.MaxCost) {
			return i18n.New("费用未知或超过单次预留，已暂停后续调用，请核账")
		}
		return nil
	}
	if err := begin(); err != nil {
		return "", err
	}
	tracked = agent.WithContinuation(tracked, func() error {
		if err := end(nil, true); err != nil {
			return err
		}
		return begin()
	})
	run := normal
	if pol.Mode == "team" {
		run = team
	}
	text, runErr := run(tracked, req)
	if err := end(runErr, false); err != nil {
		return "", err
	}
	return text, runErr
}

func finishInvocation(ctx context.Context, rpc usageRPC, task dispatch.Task, receipt map[string]any, success bool) error {
	// Even on cancellation, retry only the idempotent receipt, never the model.
	finish, cancel := context.WithTimeout(context.WithoutCancel(ctx), 12*time.Second)
	defer cancel()
	var ack struct{ ID, Status string }
	for range 2 {
		if err := rpc(finish, task.Mode, "finish", receipt, &ack); err == nil {
			if ack.ID == task.JobID && (!success || ack.Status == "answered") {
				return nil
			}
			break
		}
	}
	return i18n.New("执行回执待核对，请先查看调用记录")
}

// The checkout invokes this independently from the later summary. Team
// credentials stay inside the desktop and never reach the personal runner.
func (a *Automation) cloudEditGate(target WorkflowTarget) workspace.EditGate {
	return func(ctx context.Context, prompt string, files agent.Files, personal func(context.Context, string) ([]byte, error)) ([]byte, error) {
		req := target.agentRequest()
		req.Mode, req.GitScope, req.CloudTeamID = "cloud", target.GitScope, target.CloudTeamID
		req.RequirementID, req.Prompt, req.Model, req.Thinking = target.RequirementID, prompt, target.Model, target.Thinking
		text, err := a.dispatchEngine(ctx, req, files, func(c context.Context, current AgentRequest) (string, error) {
			out, err := personal(c, current.Model)
			return string(out), err
		})
		return []byte(text), err
	}
}
