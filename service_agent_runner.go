package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
	"railmark/internal/automation/pi"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

func (a *Automation) agentScope(ctx context.Context, req AgentRequest) (context.Context, func(), error) {
	if req.Mode == "local" {
		ctx, stop, _, err := enterLocalSpace(ctx, a, req.SpaceKey, true)
		return ctx, stop, err
	}
	if req.Mode != "cloud" || a.desk == nil {
		return nil, nil, changed
	}
	ctx, stop := registerSpaceCancel(ctx, &a.desk.spaces)
	if req.GitScope == "" {
		return ctx, stop, nil
	}
	ctx, cancel, err := a.desk.spaces.git.registerCloudScopeCancel(ctx, req.GitScope)
	if err != nil {
		stop()
		return nil, nil, err
	}
	return ctx, func() { cancel(); stop() }, nil
}

func (a *Automation) executeAgent(ctx context.Context, req AgentRequest) (string, error) {
	if req.Model != "" && !cli.ModelName.MatchString(req.Model) {
		return "", i18n.New("模型名称无效")
	}
	run := func(files agent.Files) (string, error) {
		return req.runReply(ctx, files, func(ctx context.Context, prompt string, files agent.Files) (string, error) {
			// Add independently approved tools after Code Mode has narrowed repository access.
			var active capabilityTurn
			if req.CapabilityGrant != "" {
				if !supportsLocalCapabilities(req) {
					return "", changed
				}
				extra, release, err := a.capabilityTools(ctx, req)
				if err != nil {
					return "", err
				}
				defer release()
				active, ctx = extra, extra.ctx
				files, err = files.WithCapabilities(extra.Files)
				if err != nil {
					return "", err
				}
				prompt += agent.CapabilityInstructions
			}
			req.Prompt = prompt
			reply, err := a.dispatchEngine(ctx, req, files, func(c context.Context, current AgentRequest) (string, error) {
				return runEngine(c, current, files)
			})
			if err == nil && active.grant != nil && (active.grant.Await(ctx) != nil || !active.grant.Valid(ctx)) {
				return "", changed
			}
			return reply, err
		})
	}
	if len(req.ReviewTargets) > 0 {
		return a.reviewCopies(ctx, req, func(prompt string) (string, error) {
			req.Prompt = prompt
			return run(agent.Files{})
		})
	}
	if len(req.Copies) > 0 {
		if len(req.Targets) != 0 {
			return "", i18n.New("不能混用开发分支和交付副本")
		}
		for _, copy := range req.Copies {
			req.Targets = append(req.Targets, WorkflowDeliveryRef{DirectoryID: copy.DirectoryID, Group: copy.Group, Branch: copy.Branch})
		}
	}
	if len(req.Targets) == 0 {
		return run(agent.Files{})
	}
	if req.Mode != "local" {
		return "", i18n.New("云端仓库读取需要已签署的编排授权")
	}
	ctx, stop, sess, err := enterLocalSpace(ctx, a, req.SpaceKey, true)
	if err != nil {
		return "", err
	}
	defer stop()
	refs := make([]railmark.DeliveryRef, len(req.Targets))
	for i, target := range req.Targets {
		refs[i] = railmark.DeliveryRef{DirectoryID: target.DirectoryID, Group: target.Group, Branch: target.Branch}
	}
	read := func(c context.Context) (railmark.WorkflowSnapshot, error) {
		return sess.store.WorkflowSnapshot(c, sess.team, sess.key, req.RequirementID, refs)
	}
	first, err := read(ctx)
	if err != nil {
		return "", err
	}
	guard := func(c context.Context) error {
		current, err := read(c)
		if err != nil || !reflect.DeepEqual(first, current) {
			return changed
		}
		return c.Err()
	}
	targets, err := agentTargets(req, first)
	if err != nil {
		return "", err
	}
	return workspace.WithAgentFiles(ctx, filepath.Join(sess.dir, "automation"), targets, guard, run)
}

func supportsLocalCapabilities(r AgentRequest) bool {
	if r.ReadOnly || r.LookupOnly || r.subtask || r.StageID == "" || r.ActorID == "" || r.RequirementID <= 0 {
		return false
	}
	switch r.Engine {
	case "codex", "claude", "pi", "openai", "anthropic", "grok", "custom":
		return true
	}
	return strings.HasPrefix(r.Engine, "api:")
}

func agentTargets(req AgentRequest, first railmark.WorkflowSnapshot) ([]workspace.AgentTarget, error) {
	repos, _ := workflowRepoTargets(first.Deliveries)
	targets := make([]workspace.AgentTarget, len(repos))
	for i, repo := range repos {
		targets[i].RepoTarget = repo
		if len(req.Copies) == 0 {
			continue
		}
		// WorkflowSnapshot sorts deliveries by directory and group, independently of the UI order.
		delivery := first.Deliveries[i]
		for _, copy := range req.Copies {
			if copy.DirectoryID != delivery.DirectoryID || copy.Group != delivery.Group {
				continue
			}
			if copy.Artifact == "" || copy.BaseCommit == "" || copy.Digest == "" || copy.Branch != delivery.Branch {
				return nil, changed
			}
			if err := first.CheckWorkflow(copy.Snapshot, copy.Revision); err != nil {
				return nil, err
			}
			order := WorkflowTarget{SpaceKey: req.SpaceKey, RequirementID: req.RequirementID, DirectoryID: copy.DirectoryID,
				Group: copy.Group, Branch: copy.Branch, Revision: copy.Revision}
			snapshot := first.CodeSnapshot
			snapshot.Delivery = delivery
			targets[i].Order = &workspace.WorkOrder{Previous: copy.Artifact, Target: order.targetID(snapshot), SignedRevision: copy.Revision}
			targets[i].BaseCommit, targets[i].Digest = copy.BaseCommit, copy.Digest
		}
		if targets[i].Order == nil {
			return nil, changed
		}
	}
	return targets, nil
}

func runEngine(ctx context.Context, req AgentRequest, files agent.Files) (string, error) {
	engine := req.Engine
	if strings.HasPrefix(engine, "api:") || engine == "grok" || engine == "custom" || engine == "openai" || engine == "anthropic" {
		path, err := directConfigPath()
		if err != nil {
			return "", err
		}
		provider, err := direct.ResolveProvider(path, engine, req.Model)
		if err != nil {
			return "", err
		}
		agent.Started(ctx)
		return direct.Stream(ctx, provider, req.systemPrompt(), req.Prompt, files)
	}
	dir, err := os.MkdirTemp("", "railmark-collab-")
	if err != nil {
		return "", i18n.New("无法创建协作临时目录")
	}
	defer os.RemoveAll(dir)
	if engine == "pi" {
		home, _ := os.UserHomeDir()
		bin := cli.FindCLI("pi", home)
		if bin == "" {
			return "", i18n.New("未检测到 Pi，请先安装并重新检测")
		}
		out, err := pi.Run(ctx, bin, dir, req.Model, req.Thinking, req.Prompt, files)
		return string(out), err
	}
	prompt := files.Prompt(req.Prompt)
	text := cli.Text
	if req.CodeMode {
		text = cli.ProgramText
	}
	for round := range 32 {
		if round > 0 {
			if err := agent.Continue(ctx); err != nil {
				return "", err
			}
		}
		out, err := text(ctx, engine, dir, req.Model, prompt)
		if err != nil {
			return "", err
		}
		next, err := files.Next(ctx, string(out))
		if err != nil {
			return "", err
		}
		if next == "" {
			return string(out), nil
		}
		history, _ := json.Marshal(string(out))
		prompt += "\n上轮请求：" + string(history) + "\n" + next
		if len(prompt) > 2<<20 {
			return "", i18n.New("文件工具上下文超过上限")
		}
	}
	return "", i18n.New("文件工具调用超过轮次上限")
}
