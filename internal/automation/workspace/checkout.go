package workspace

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
	"railmark/internal/gitops"
	"railmark/internal/platform"
)

type Task struct {
	Workflow                                                                *WorkOrder
	History                                                                 []evidence.Transition
	Title, Background, Scope, Acceptance, Project, Directory, Branch, Group string
	RequirementID                                                           int64
	Items                                                                   []evidence.Item
	Check                                                                   func(context.Context) error
	Code                                                                    evidence.Code
	Memory                                                                  func(func(context.Context) error) evidence.Memory
}

type Change struct {
	Path   string `json:"path"`
	Status string `json:"status"`
}

type RunResult struct {
	Artifact    string   `json:"artifact"`
	Digest      string   `json:"digest"`
	Directory   string   `json:"directory"`
	Branch      string   `json:"branch"`
	BaseCommit  string   `json:"baseCommit"`
	Summary     string   `json:"summary"`
	Changes     []Change `json:"changes"`
	MoreChanges bool     `json:"moreChanges"`
}

func RunCode(ctx context.Context, provider, location string, task Task, progress func(string)) (RunResult, error) {
	bin := provider
	if provider == "antigravity" && task.Workflow != nil {
		bin = "agy"
	} else if provider != "codex" && provider != "claude" {
		return RunResult{}, errors.New("请选择 Codex 或 Claude Code")
	}
	home, _ := os.UserHomeDir()
	binary, err := filepath.EvalSymlinks(cli.FindCLI(bin, home))
	if err != nil || !filepath.IsAbs(binary) || !outside(binary, task.Directory) {
		return RunResult{}, errors.New("未找到所选 CLI，请安装后重试")
	}
	if !filepath.IsAbs(task.Directory) || len(task.Title)+len(task.Background)+len(task.Scope)+len(task.Acceptance) > cli.MaxDocument {
		return RunResult{}, errors.New("项目路径或需求内容无效")
	}
	git, err := gitops.Executable()
	if err != nil {
		return RunResult{}, err
	}
	git, err = filepath.EvalSymlinks(git)
	if err != nil || !outside(git, task.Directory) {
		return RunResult{}, errors.New("请使用项目外的 Git")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Minute)
	defer cancel()
	progress("正在准备分支副本…")
	dir, base, err := checkout(ctx, location, task)
	if err != nil {
		if ctx.Err() != nil {
			return RunResult{}, cli.OperationError(ctx, "准备分支副本")
		}
		return RunResult{}, err
	}
	keep := false
	defer func() {
		if !keep {
			os.RemoveAll(dir)
		}
	}()
	state, err := os.MkdirTemp("", "railmark-code-")
	if err != nil {
		return RunResult{}, errors.New("无法创建 CLI 临时目录")
	}
	defer os.RemoveAll(state)
	edit := cli.RunAgent
	if w := task.Workflow; w != nil {
		if w.Previous != "" {
			if err := w.restore(ctx, location, dir, base); err != nil {
				return RunResult{}, err
			}
		}
		edit = func(ctx context.Context, provider, dir, state, prompt, schema string, mode cli.AgentMode) ([]byte, error) {
			if provider == "antigravity" {
				return editAntigravity(ctx, binary, dir, state, prompt, task)
			}
			return cli.RunAgentModel(ctx, provider, dir, state, prompt, schema, mode, w.Model)
		}
	}
	out, err := prepareEdit(ctx, task, provider, dir, state, base, progress, edit)
	if err != nil {
		return RunResult{}, err
	}
	progress("正在核对变更文件…")
	status, err := repositoryGit(ctx, dir, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
	if err != nil {
		return RunResult{}, errors.New("无法核对工作副本的变更")
	}
	if err := task.checkBase(ctx, base); err != nil {
		return RunResult{}, err
	}
	changes, more := changesFromStatus(status)
	var directory string
	if len(changes) > 0 {
		directory = dir
	}
	summary := []rune(strings.TrimSpace(string(out)))
	result := RunResult{Directory: directory, Branch: task.Branch, BaseCommit: base,
		Summary: string(summary[:min(len(summary), 6000)]), Changes: changes, MoreChanges: more}
	if task.Workflow != nil {
		if err := task.Workflow.seal(ctx, location, &result); err != nil {
			return RunResult{}, err
		}
	}
	keep = directory != ""
	return result, nil
}

func checkout(ctx context.Context, location string, task Task) (string, string, error) {
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	root, err := repositoryGit(ctx, task.Directory, "rev-parse", "--show-toplevel")
	if err != nil || !gitops.IsRoot(task.Directory, gitops.Line(root)) {
		return "", "", errors.New("关联目录没有可用的 Git 仓库")
	}
	branch := task.Branch
	if branch == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
		return "", "", errors.New("请绑定有效的本地开发分支")
	}
	ref := "refs/heads/" + branch
	base, err := repositoryGit(ctx, task.Directory, "show-ref", "--verify", "--hash", "--", ref)
	if err != nil {
		return "", "", errors.New("本地开发分支不存在，请检查绑定")
	}
	base = strings.TrimSpace(base)
	if err := os.MkdirAll(location, 0700); err != nil {
		return "", "", errors.New("无法准备任务目录")
	}
	work, err := os.MkdirTemp(location, fmt.Sprintf("%s-", time.Now().Format("20060102")))
	if err != nil {
		return "", "", errors.New("无法创建分支副本")
	}
	keep := false
	defer func() {
		if !keep {
			os.RemoveAll(work)
		}
	}()
	if _, err := repositoryGit(ctx, work, "clone", "--no-local", "--no-checkout", "--single-branch",
		"--depth=1", "--no-tags", "--template=", "--branch", branch, "--", task.Directory, "."); err != nil {
		return "", "", errors.New("无法复制开发分支，请检查 Git 仓库及其访问权限")
	}
	snapshot, err := repositoryGit(ctx, work, "show-ref", "--verify", "--hash", "--", ref)
	if err != nil || strings.TrimSpace(snapshot) != base {
		return "", "", errors.New("开发分支在准备期间已变化，请重试")
	}
	if _, err := repositoryGit(ctx, work, "remote", "remove", "origin"); err != nil {
		return "", "", errors.New("无法隔离分支副本")
	}
	if _, err := repositoryGit(ctx, work, "checkout", "--detach", base, "--"); err != nil {
		return "", "", errors.New("无法检出分支副本")
	}
	keep = true
	return work, base, nil
}

func repositoryGit(ctx context.Context, path string, args ...string) (string, error) {
	var env []string
	for _, entry := range platform.ChildEnv() {
		if !strings.HasPrefix(strings.ToUpper(entry), "GIT_") {
			env = append(env, entry)
		}
	}
	env = append(env, "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_NO_LAZY_FETCH=1",
		"GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "GIT_ALLOW_PROTOCOL=file")
	flags := []string{"-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false"}
	binary, err := gitops.Executable()
	if err != nil {
		return "", err
	}
	out, err := cli.Command(ctx, binary, path, env, nil, append(flags, args...)...)
	return string(out), err
}

func changesFromStatus(status string) ([]Change, bool) {
	changes := []Change{}
	for line := range strings.SplitSeq(status, "\x00") {
		if len(line) < 4 {
			continue
		}
		if len(changes) == 60 {
			return changes, true
		}
		changes = append(changes, Change{Path: line[3:], Status: strings.TrimSpace(line[:2])})
	}
	return changes, false
}
