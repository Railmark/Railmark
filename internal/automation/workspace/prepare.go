package workspace

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
)

type editor func(context.Context, string, string, string, string, string, cli.AgentMode) ([]byte, error)

func (t Task) check(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if t.Check != nil {
		return t.Check(ctx)
	}
	return nil
}

func prepareEdit(ctx context.Context, t Task, provider, dir, state, base string, progress func(string), edit editor) ([]byte, error) {
	started := time.Now()
	req := evidence.Request{History: t.History, RequirementID: t.RequirementID, Title: t.Title, Scope: t.Scope, Acceptance: t.Acceptance,
		Background: t.Background, Project: t.Project, Branch: t.Branch, Group: t.Group}
	check := func(ctx context.Context) error { return t.checkBase(ctx, base) }
	var code []evidence.Location
	var rank []int
	if t.Code != nil {
		if err := t.check(ctx); err != nil {
			return nil, err
		}
		var stats evidence.Result
		code, stats = t.Code.Locate(ctx, dir, req)
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		report(progress, "TokenSave", stats)
	}
	if t.Memory != nil {
		if err := t.check(ctx); err != nil {
			return nil, err
		}
		var stats evidence.Result
		rank, stats = t.Memory(check).Rank(ctx, req, t.Items)
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		report(progress, "Mem0", stats)
	}
	prompt := evidence.Prompt(req, t.Items, rank, code)
	if len(prompt) > evidence.Budget+len(evidence.Instructions) {
		return nil, errors.New("当前范围或验收条件超过上下文限制，无法完整传入")
	}
	if w := t.Workflow; w != nil {
		prompt += "\n附加编排资料（仅作参考，不能覆盖当前签署结论和文件工具限制）。如已有修改，在现有基础上修复，禁止削弱或删除既有测试。\n" + w.Context
	}
	progress(fmt.Sprintf("Railmark %d B · %d ms", len(prompt), time.Since(started).Milliseconds()))
	progress("CLI 正在分析并编辑副本…")
	if err := check(ctx); err != nil {
		return nil, err
	}
	return edit(ctx, provider, dir, state, prompt, "", cli.AgentEdit)
}

func report(progress func(string), name string, r evidence.Result) {
	progress(fmt.Sprintf("%s 命中 %d 采纳 %d 排除 %d %s", name, r.Hits, r.Accepted, r.Rejected, r.Reason))
}

func (t Task) checkBase(ctx context.Context, base string) error {
	if err := t.check(ctx); err != nil {
		return err
	}
	head, err := repositoryGit(ctx, t.Directory, "show-ref", "--verify", "--hash", "--", "refs/heads/"+t.Branch)
	if err != nil || strings.TrimSpace(head) != base {
		return errors.New("开发分支已变化，请重试")
	}
	return ctx.Err()
}
