package workspace

import (
	"context"
	"encoding/json"
	"os"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/evidence"
	"railmark/lib/i18n"
)

func controlledFiles(root *os.Root, edit bool, check func(context.Context) error) agent.Files {
	tools := fileTools
	if !edit {
		tools = tools[:2]
	}
	return agent.Files{Tools: tools, Call: func(ctx context.Context, name string, args json.RawMessage) (string, error) {
		if check != nil {
			if err := check(ctx); err != nil {
				return "", err
			}
		}
		raw, err := json.Marshal(map[string]any{"name": name, "arguments": args})
		if err != nil {
			return "", err
		}
		value, err := callFileTool(root, raw)
		if err == nil && evidence.Sensitive(value) {
			return "", i18n.New("已隔离含疑似凭据的内容")
		}
		return value, err
	}}
}

type AgentTarget struct {
	RepoTarget
	Order      *WorkOrder
	BaseCommit string
	Digest     string
}

func (t AgentTarget) restore(ctx context.Context, location string, copy *deliveryCopy, base string) error {
	if t.Order == nil {
		return nil
	}
	if t.BaseCommit != base {
		return staleArtifact
	}
	files, digest, err := t.Order.load(ctx, location, base)
	if err != nil {
		return err
	}
	if digest != t.Digest {
		return staleArtifact
	}
	return apply(copy.root, files)
}

func WithAgentFiles(ctx context.Context, location string, targets []AgentTarget, guard func(context.Context) error, run func(agent.Files) (string, error)) (string, error) {
	if len(targets) == 0 {
		return run(agent.Files{})
	}
	roots := make([]agent.Files, 0, len(targets))
	repos := make([]RepoTarget, len(targets))
	for i, target := range targets {
		repos[i] = target.RepoTarget
	}
	bases, err := ProbeBranches(ctx, repos)
	if err != nil {
		return "", err
	}
	check := func(ctx context.Context) error {
		if err := guard(ctx); err != nil {
			return err
		}
		return CheckBranches(ctx, repos, bases)
	}
	for _, t := range targets {
		if err := check(ctx); err != nil {
			return "", err
		}
		copy, base, err := checkout(ctx, location, Task{Directory: t.Directory, Branch: t.Branch, Workflow: t.Order})
		if err != nil {
			return "", err
		}
		defer copy.close(false)
		if base != bases[targetKey(t.RepoTarget)] {
			return "", i18n.New("开发分支已变化")
		}
		if err := t.restore(ctx, location, copy, base); err != nil {
			return "", err
		}
		roots = append(roots, controlledFiles(copy.root, false, func(c context.Context) error {
			if err := copy.check(); err != nil {
				return err
			}
			return check(c)
		}))
	}
	files := roots[0]
	if len(roots) > 1 {
		files = multiRepoFiles(roots)
	}
	result, err := run(files)
	if err != nil {
		return "", err
	}
	if err := check(ctx); err != nil {
		return "", err
	}
	for _, target := range targets {
		if target.Order == nil {
			continue
		}
		_, digest, err := target.Order.load(ctx, location, target.BaseCommit)
		if err != nil || digest != target.Digest {
			return "", staleArtifact
		}
	}
	return result, nil
}

func multiRepoFiles(roots []agent.Files) agent.Files {
	tools := append([]agent.Tool(nil), roots[0].Tools...)
	for i := range tools {
		tools[i].Description += " Prefix path with repository number, e.g. 1/src or 2/."
	}
	return agent.Files{Tools: tools, MultiRepo: true, Call: func(ctx context.Context, name string, args json.RawMessage) (string, error) {
		var input map[string]string
		if json.Unmarshal(args, &input) != nil {
			return "", i18n.New("无效的文件操作参数")
		}
		repo, path, _ := strings.Cut(input["path"], "/")
		if len(repo) != 1 || repo[0] < '1' || int(repo[0]-'1') >= len(roots) {
			return "", i18n.New("请选择有效仓库编号")
		}
		input["path"] = path
		data, _ := json.Marshal(input)
		return roots[repo[0]-'1'].Call(ctx, name, data)
	}}
}
