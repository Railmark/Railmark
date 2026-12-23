package gitops

import (
	"context"
	"errors"
	"strings"
	"time"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

func CreateAndCheckoutBranch(ctx context.Context, dir model.Directory, locker *Locker, branch, baseBranch string) error {
	unlock, err := locker.Lock(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()

	state := Inspect(ctx, dir, "", false)
	if state.Issue != "" {
		return errors.New(state.Issue)
	}
	if err := CheckOperationState(ctx, dir.Path, state); err != nil {
		return err
	}

	branch = model.LocalBranchName(branch)
	if branch == "" || branch == "HEAD" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
		return i18n.New("请填写有效的 Git 分支名称")
	}
	newRef := "refs/heads/" + branch
	if _, err := Run(ctx, dir.Path, "check-ref-format", newRef); err != nil {
		return i18n.New("请填写有效的 Git 分支名称")
	}
	if BranchRefExists(ctx, dir.Path, newRef) {
		return i18n.New("本地已存在同名分支，请直接切换或从分支列表选择")
	}

	startRef := "HEAD"
	baseBranch = strings.TrimSpace(baseBranch)
	if baseBranch != "" {
		resolved := baseBranch
		if !BranchRefExists(ctx, dir.Path, baseBranch) {
			if strings.HasPrefix(baseBranch, "refs/") {
				return i18n.New("选定的起点分支已失效")
			}
			_, resolved = ResolveTargetBranch(ctx, dir.Path, baseBranch)
		}
		if resolved == "" {
			return i18n.Errorf("本地和 origin 都找不到目标合入分支 %s", baseBranch)
		}
		startRef = resolved
	} else if state.Head == "" {
		return i18n.New("当前仓库还没有提交，无法创建分支")
	}

	ctxOp, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	oid, err := incoming(ctx, dir.Path, "checkout", startRef)
	if err != nil {
		return err
	}
	out, err := Command(ctxOp, dir.Path,
		"-c", "submodule.propagateBranches=false",
		"switch", "--no-overwrite-ignore", "--no-guess", "--no-recurse-submodules", "--no-track", "-c", branch, oid,
	).CombinedOutput()
	if err == nil {
		return nil
	}
	if ctxOp.Err() != nil {
		return i18n.New("创建并切换分支超时，请核对工作区状态")
	}
	msg := string(out)
	if strings.Contains(msg, "would be overwritten") {
		return i18n.New("操作会覆盖本地文件，请先处理未跟踪或被忽略的文件")
	}
	return i18n.New("创建并切换分支失败，请检查起点引用和仓库权限")
}
