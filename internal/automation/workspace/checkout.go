package workspace

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"time"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/pi"
	"railmark/internal/gitops"
	"railmark/internal/platform"
	"railmark/lib/i18n"
)

// EditGate is applied after checkout and revision checks, just before
// launching the editing engine. A team engine only receives controlled files.
type EditGate func(context.Context, string, agent.Files, func(context.Context, string) ([]byte, error)) ([]byte, error)

type Task struct {
	EditGate                                                                EditGate
	Workflow                                                                *WorkOrder
	History                                                                 []evidence.Transition
	Title, Background, Scope, Acceptance, Project, Directory, Branch, Group string
	RequirementID                                                           int64
	Children                                                                []evidence.ChildRequirement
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
	Existing    bool     `json:"existing,omitempty"`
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
	release, err := queueRepository(ctx, task.Directory)
	if err != nil {
		return RunResult{}, err
	}
	defer release()
	notify := progress
	progress = func(text string) {
		agent.Send(ctx, "tool.update", agent.Payload{ToolName: "checkout", Summary: text})
		notify(text)
	}
	bin := provider
	directAPI := task.Workflow != nil && (strings.HasPrefix(provider, "api:") || provider == "grok" || provider == "custom")
	if provider == "antigravity" && task.Workflow != nil {
		bin = "agy"
	} else if provider != "codex" && provider != "claude" && !(provider == "pi" && task.Workflow != nil) && !directAPI {
		return RunResult{}, i18n.New("请选择 Codex 或 Claude Code")
	}
	home, _ := os.UserHomeDir()
	var binary string
	if !directAPI {
		var err error
		binary, err = filepath.EvalSymlinks(cli.FindCLI(bin, home))
		if err != nil || !filepath.IsAbs(binary) || !outside(binary, task.Directory) {
			return RunResult{}, i18n.New("未找到所选 CLI，请安装后重试")
		}
	}
	if !filepath.IsAbs(task.Directory) || len(task.Title)+len(task.Background)+len(task.Scope)+len(task.Acceptance) > cli.MaxDocument {
		return RunResult{}, i18n.New("项目路径或需求内容无效")
	}
	git, err := gitops.Executable()
	if err != nil {
		return RunResult{}, err
	}
	git, err = filepath.EvalSymlinks(git)
	if err != nil || !outside(git, task.Directory) {
		return RunResult{}, i18n.New("请使用项目外的 Git")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Minute)
	defer cancel()
	progress(i18n.Text("正在准备分支副本…"))
	copy, base, err := checkout(ctx, location, task)
	if err != nil {
		if ctx.Err() != nil {
			return RunResult{}, cli.OperationError(ctx, "准备分支副本")
		}
		return RunResult{}, err
	}
	dir := copy.root.Name()
	keep := false
	defer func() { copy.close(keep) }()
	originalCheck := task.Check
	task.Check = func(c context.Context) error {
		if err := copy.check(); err != nil {
			return err
		}
		if originalCheck != nil {
			return originalCheck(c)
		}
		return c.Err()
	}
	state, err := os.MkdirTemp("", "railmark-code-")
	if err != nil {
		return RunResult{}, i18n.New("无法创建 CLI 临时目录")
	}
	defer os.RemoveAll(state)
	edit := cli.RunAgent
	if w := task.Workflow; w != nil {
		if w.Previous != "" {
			if err := w.restore(ctx, location, copy.root, base); err != nil {
				return RunResult{}, err
			}
		}
		edit = func(ctx context.Context, provider, dir, state, prompt, schema string, mode cli.AgentMode) ([]byte, error) {
			files := controlledFiles(copy.root, true, func(c context.Context) error { return task.checkBase(c, base) })
			personal := func(ctx context.Context, model string) ([]byte, error) {
				if provider == "pi" {
					return pi.Run(ctx, binary, state, model, w.Thinking, prompt, files)
				}
				if directAPI {
					resolved, err := direct.ResolveProvider(filepath.Join(filepath.Dir(location), "ai-providers.json"), provider, model)
					if err != nil {
						return nil, err
					}
					agent.Started(ctx)
					text, err := direct.Stream(ctx, resolved, "在独立副本中按签署范围修改。只调用受控文件工具，完成后用中文说明改动和未核对项。", prompt, files)
					return []byte(text), err
				}
				if provider == "antigravity" {
					return editAntigravity(ctx, binary, copy.root, state, prompt, task)
				}
				return cli.RunAgentModel(ctx, provider, dir, state, prompt, schema, mode, model)
			}
			if task.EditGate != nil {
				return task.EditGate(ctx, prompt, files, personal)
			}
			return personal(ctx, w.Model)
		}
	}
	out, err := prepareEdit(ctx, task, provider, dir, state, base, progress, edit)
	if err != nil {
		return RunResult{}, err
	}
	progress(i18n.Text("正在核对变更文件…"))
	status, err := copyGit(ctx, copy, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
	if err != nil {
		return RunResult{}, i18n.New("无法核对工作副本的变更")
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
		if !more && len(changes) == 0 && task.Workflow.AllowExisting && task.Workflow.Previous == "" {
			result.Existing, result.Directory = true, dir
		}
		if err := task.Workflow.seal(ctx, location, copy, &result); err != nil {
			return RunResult{}, err
		}
	}
	keep = result.Directory != ""
	return result, nil
}

func checkout(ctx context.Context, location string, task Task) (*deliveryCopy, string, error) {
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	if err := preflightCopy(location, task.Workflow); err != nil {
		return nil, "", err
	}
	root, err := repositoryGit(ctx, task.Directory, "rev-parse", "--show-toplevel")
	if err != nil || !gitops.IsRoot(task.Directory, gitops.Line(root)) {
		return nil, "", i18n.New("关联目录没有可用的 Git 仓库")
	}
	branch := task.Branch
	if branch == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
		return nil, "", i18n.New("请绑定有效的本地开发分支")
	}
	ref := "refs/heads/" + branch
	base, err := repositoryGit(ctx, task.Directory, "show-ref", "--verify", "--hash", "--", ref)
	if err != nil {
		return nil, "", i18n.New("本地开发分支不存在，请检查绑定")
	}
	base = strings.TrimSpace(base)
	work, err := openCopy(location, "", true)
	if err != nil {
		return nil, "", err
	}
	keep := false
	defer func() {
		if !keep {
			work.close(false)
		}
	}()
	git := func(args ...string) (string, error) {
		return copyGit(ctx, work, args...)
	}
	if _, err := git("clone", "--no-local", "--no-checkout", "--single-branch",
		"--depth=1", "--no-tags", "--template=", "--branch", branch, "--", task.Directory, "."); err != nil {
		return nil, "", i18n.New("无法复制开发分支，请检查 Git 仓库及其访问权限")
	}
	snapshot, err := git("show-ref", "--verify", "--hash", "--", ref)
	if err != nil || strings.TrimSpace(snapshot) != base {
		return nil, "", i18n.New("开发分支在准备期间已变化，请重试")
	}
	if _, err := git("remote", "remove", "origin"); err != nil {
		return nil, "", i18n.New("无法隔离分支副本")
	}
	if _, err := git("checkout", "--detach", base, "--"); err != nil {
		return nil, "", i18n.New("无法检出分支副本")
	}
	keep = true
	return work, base, nil
}

func repositoryGit(ctx context.Context, path string, args ...string) (string, error) {
	return runGit(ctx, path, nil, args...)
}

func copyGit(ctx context.Context, copy *deliveryCopy, args ...string) (string, error) {
	if err := copy.check(); err != nil {
		return "", err
	}
	return runGit(ctx, copy.root.Name(), copy.info, args...)
}

func runGit(ctx context.Context, path string, identity os.FileInfo, args ...string) (string, error) {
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
	args = append(flags, args...)
	if identity != nil {
		binary, args = checkedGitCommand(identity, binary, args)
	}
	out, err := cli.Command(ctx, binary, path, env, nil, args...)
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
