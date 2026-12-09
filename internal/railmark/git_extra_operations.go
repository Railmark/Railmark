package railmark

import (
	"context"
	"errors"
	"strings"
	"time"
)

func (s *Store) CreateAndCheckoutBranch(ctx context.Context, directoryID int64, branch, baseBranch string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	unlock, err := s.lockGitDirectory(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()

	state := InspectGit(ctx, dir, "", false)
	if state.Issue != "" {
		return errors.New(state.Issue)
	}
	if err := checkGitOperationState(ctx, dir.Path, state); err != nil {
		return err
	}

	branch = localBranchName(branch)
	if branch == "" || branch == "HEAD" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
		return errors.New("请填写有效的 Git 分支名称")
	}
	newRef := "refs/heads/" + branch
	if _, err := git(ctx, dir.Path, "check-ref-format", newRef); err != nil {
		return errors.New("请填写有效的 Git 分支名称")
	}
	if gitBranchRefExists(ctx, dir.Path, newRef) {
		return errors.New("本地已存在同名分支，请直接切换或从分支列表选择")
	}

	startRef := "HEAD"
	baseBranch = strings.TrimSpace(baseBranch)
	if baseBranch != "" {
		_, resolved := resolveTargetBranch(ctx, dir.Path, baseBranch)
		if resolved == "" {
			return errors.New("本地和 origin 都找不到目标合入分支 " + baseBranch)
		}
		startRef = resolved
	} else if state.Head == "" {
		return errors.New("当前仓库还没有提交，无法创建分支")
	}

	ctxOp, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	out, err := gitCommand(ctxOp, dir.Path,
		"-c", "core.hooksPath=/dev/null",
		"-c", "submodule.propagateBranches=false",
		"switch", "--no-guess", "--no-recurse-submodules", "--no-track", "-c", branch, startRef,
	).CombinedOutput()
	if err == nil {
		return nil
	}
	if ctxOp.Err() != nil {
		return errors.New("创建并切换分支超时，请核对工作区状态")
	}
	msg := string(out)
	if strings.Contains(msg, "would be overwritten") {
		return errors.New("操作会覆盖本地文件，请先处理未跟踪或被忽略的文件")
	}
	return errors.New("创建并切换分支失败，请检查起点引用和仓库权限")
}

func (s *Store) PushGitBranch(ctx context.Context, directoryID int64, branch, pushTarget string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	unlock, err := s.lockGitDirectory(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()

	state := InspectGit(ctx, dir, "", false)
	if state.Issue != "" {
		return errors.New(state.Issue)
	}
	if state.Conflicted > 0 {
		return errors.New("工作区有冲突，请先解决冲突后再推送")
	}
	if state.Branch == "" {
		return errors.New("请先切换到需要推送的本地分支")
	}
	if expected := localBranchName(branch); expected != "" && expected != state.Branch {
		return errors.New("当前检出分支已变化，请刷新后核对再推送")
	}

	remote := resolvePushRemote(ctx, dir.Path, state.Branch)
	if remote == "" {
		return errors.New("未配置 origin 远程仓库，无法推送")
	}
	target := localBranchName(pushTarget)
	if target == "" {
		target = state.Branch
	}
	if _, err := git(ctx, dir.Path, "check-ref-format", "refs/heads/"+target); err != nil {
		return errors.New("预期推送目标分支名称无效")
	}

	ctxOp, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	refspec := "refs/heads/" + state.Branch + ":refs/heads/" + target
	out, err := gitCommand(ctxOp, dir.Path,
		"-c", "core.hooksPath=/dev/null",
		"push", "-u", "--no-recurse-submodules", "--", remote, refspec,
	).CombinedOutput()
	if err == nil {
		return nil
	}
	if ctxOp.Err() != nil {
		return errors.New("推送超时，请检查网络连接和远程仓库状态")
	}
	msg := string(out)
	switch {
	case strings.Contains(msg, "non-fast-forward") || strings.Contains(msg, "[rejected]"):
		return errors.New("远端分支有更新，无法直接推送，请先拉取并合并上游分支")
	case strings.Contains(msg, "Permission") || strings.Contains(msg, "Authentication") || strings.Contains(msg, "403"):
		return errors.New("推送失败，请检查 Git 凭据或仓库写入权限")
	default:
		return errors.New("推送失败，请检查远程仓库地址、网络和分支权限")
	}
}

func resolvePushRemote(ctx context.Context, path, branch string) string {
	if out, err := git(ctx, path, "config", "--get", "branch."+branch+".remote"); err == nil {
		if remote := gitLine(out); remote != "" && remote != "." {
			return remote
		}
	}
	if _, err := git(ctx, path, "remote", "get-url", "origin"); err == nil {
		return "origin"
	}
	return ""
}
