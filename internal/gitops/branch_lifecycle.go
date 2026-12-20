package gitops

import (
	"context"
	"errors"
	"strings"
	"time"

	"railmark/internal/model"
)

func AbortOperation(ctx context.Context, dir model.Directory, locker *Locker, op string) error {
	unlock, err := locker.Lock(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()
	if issue := DirectoryIssue(ctx, dir.Path); issue != "" {
		return errors.New(issue)
	}
	if err := checkAbortOperation(ctx, dir.Path, op); err != nil {
		return err
	}
	ctxOp, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	if _, err := Command(ctxOp, dir.Path, op, "--abort").CombinedOutput(); err != nil {
		return errors.New("中止 Git 操作失败，请在项目目录核对状态")
	}
	return nil
}

// Shared by the reviewed snapshot and the execution path under the write lock.
func checkAbortOperation(ctx context.Context, path, op string) error {
	if op == "" || detectInProgressOp(ctx, path) != op {
		return errors.New("当前 Git 操作已变化，请刷新后重新核对")
	}
	// Sequencer rollback can restore other commits or an autostash.
	if op != "merge" {
		return errors.New("无法安全核对恢复来源，请使用受信任的外部 Git 客户端处理中止")
	}
	_, err := incoming(ctx, path, "abort", "HEAD")
	return err
}

func CheckoutRemoteBranch(ctx context.Context, dir model.Directory, locker *Locker, remoteRef string) error {
	if !strings.HasPrefix(remoteRef, "refs/remotes/") {
		return errors.New("请选择有效的远程跟踪分支")
	}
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
	if !BranchRefExists(ctx, dir.Path, remoteRef) {
		return errors.New("找不到所选远程分支，请刷新分支列表")
	}
	_, localName, ok := strings.Cut(strings.TrimPrefix(remoteRef, "refs/remotes/"), "/")
	if !ok || localName == "" || localName == "HEAD" {
		return errors.New("无法从远程引用解析本地分支名")
	}
	if BranchRefExists(ctx, dir.Path, "refs/heads/"+localName) {
		return errors.New("本地已存在同名分支 " + localName + "，请直接切换或重命名")
	}
	ctxOp, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	if _, err := incoming(ctx, dir.Path, "checkout", remoteRef); err != nil {
		return err
	}
	out, err := Command(ctxOp, dir.Path,
		"-c", "submodule.propagateBranches=false",
		"switch", "--no-overwrite-ignore", "--no-recurse-submodules", "--track", "-c", localName, remoteRef,
	).CombinedOutput()
	if err == nil {
		return nil
	}
	if strings.Contains(string(out), "would be overwritten") {
		return errors.New("检出远程分支会覆盖本地文件，请先处理未跟踪或被忽略的文件")
	}
	return errors.New("检出远程分支失败，请检查工作区状态")
}

func DeleteLocalBranch(ctx context.Context, dir model.Directory, locker *Locker, branch string, force bool) error {
	name := model.LocalBranchName(branch)
	if name == "" || name == "HEAD" || name == "main" || name == "master" {
		return errors.New("默认主分支和当前特殊引用不支持在此删除")
	}
	unlock, err := locker.Lock(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()

	state := Inspect(ctx, dir, "", false)
	if state.Issue != "" {
		return errors.New(state.Issue)
	}
	if state.Branch == name {
		return errors.New("不能删除当前正在检出的分支")
	}
	if !BranchRefExists(ctx, dir.Path, "refs/heads/"+name) {
		return errors.New("本地找不到要删除的分支")
	}
	flag := "-d"
	if force {
		flag = "-D"
	}
	ctxOp, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := CheckHooks(ctx, dir.Path, "reference-transaction"); err != nil {
		return err
	}
	out, err := Command(ctxOp, dir.Path, "branch", flag, "--", name).CombinedOutput()
	if err == nil {
		return nil
	}
	if !force && strings.Contains(string(out), "not fully merged") {
		return errors.New("该分支尚有未合并的提交，如需强制删除请再次确认")
	}
	return errors.New("删除本地分支失败，请检查仓库状态")
}

func FetchDirectory(ctx context.Context, dir model.Directory, locker *Locker) model.GitBatchFetchResult {
	unlock, lockErr := locker.Lock(dir.Path)
	if lockErr != nil {
		return model.GitBatchFetchResult{DirectoryID: dir.ID, Error: lockErr.Error()}
	}
	fetchErr := FetchOrigin(ctx, dir.Path)
	fetchedAt := FetchedAt(ctx, dir.Path)
	unlock()
	return model.GitBatchFetchResult{DirectoryID: dir.ID, FetchedAt: fetchedAt, Error: fetchErr}
}
