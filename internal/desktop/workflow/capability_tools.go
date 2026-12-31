package workflow

import (
	"context"

	"railmark/internal/automation/agent"
	cap "railmark/internal/automation/capability"
	"railmark/internal/desktop/capabilities"
	"railmark/internal/desktop/cloud"
)

type capabilityTurn struct {
	agent.Files
	ctx   context.Context
	grant *cap.Grant
}

func (a *Automation) capabilityTools(ctx context.Context, req AgentRequest) (capabilityTurn, func(), error) {
	var empty capabilityTurn
	if req.CapabilityGrant == "" || !supportsLocalCapabilities(req) || ctx.Err() != nil {
		return empty, nil, changed
	}
	scope := req.SpaceKey
	if req.Mode == "local" {
		scope = "desktop:" + scope
	} else if req.Mode != "cloud" || req.GitScope == "" {
		return empty, nil, changed
	}
	git, e := a.capabilities.Scope(scope)
	if e != nil || git != req.GitScope {
		return empty, nil, changed
	}
	if req.Mode == "cloud" {
		bound, err := cloud.ParseGitScope(git)
		if err != nil || bound.TeamID != req.CloudTeamID {
			return empty, nil, changed
		}
	}
	m, e := a.capabilities.Broker(scope)
	if e != nil {
		return empty, nil, changed
	}
	who := cap.Identity{SessionID: req.SessionID, RunID: req.RunID, StageID: req.StageID, ActorID: req.ActorID, Engine: req.Engine, RequirementID: req.RequirementID}
	g, e := m.Take(req.CapabilityGrant, who)
	if e != nil {
		return empty, nil, changed
	}
	release := func() { m.Cancel(req.CapabilityGrant) }
	if !g.Valid(ctx) {
		release()
		return empty, nil, changed
	}
	stop := context.AfterFunc(ctx, release)
	files := capabilities.Files(g)
	if len(files.Tools) == 0 {
		stop()
		release()
		return empty, nil, changed
	}
	linked, unlink := g.Link(ctx)
	return capabilityTurn{files, linked, g}, func() { unlink(); stop(); release() }, nil
}
