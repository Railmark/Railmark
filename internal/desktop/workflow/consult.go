package workflow

import (
	"context"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/consult"
)

// ConsultNode accepts no command, engine, model or prompt. A desktop pulse
// can only execute work independently claimed from the pinned deployment.
func (a *Automation) ConsultNode(ctx context.Context, raw string) (string, error) {
	return a.dispatch.ConsultNode(ctx, raw)
}

func (a *Automation) ConsultLocal(ctx context.Context, raw string) (string, error) {
	return a.dispatch.ConsultLocal(ctx, raw)
}

func (a *Automation) runTeamEngine(ctx context.Context, req AgentRequest, files agent.Files) (string, error) {
	env, err := a.dispatch.TeamEnvironment(req.GitScope, req.CloudTeamID)
	if err != nil {
		return "", err
	}
	engine := consult.Engine{ID: strings.TrimPrefix(req.Engine, "api:"), Model: req.Model, Thinking: req.Thinking}
	system := req.systemPrompt()
	if req.subtask {
		system = "在独立副本中按签署范围修改。只调用受控文件工具，完成后用中文说明改动和未核对项。"
	}
	return env.Run(ctx, engine, system, req.Prompt, files, req.ReadOnly)
}
