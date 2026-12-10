package railmark

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"
)

type GitBatchFetchResult struct {
	DirectoryID int64  `json:"directoryId"`
	FetchedAt   string `json:"fetchedAt"`
	Error       string `json:"error"`
}

func (s *Store) AbortGitOperation(ctx context.Context, directoryID int64, op string) error {
	switch op {
	case "merge", "rebase", "cherry-pick", "revert":
	default:
		return errors.New("不支持中止该 Git 操作")
	}
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	unlock, err := s.lockGitDirectory(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()
	if issue := gitDirectoryIssue(ctx, dir.Path); issue != "" {
		return errors.New(issue)
	}
	if actual := detectInProgressOp(ctx, dir.Path); actual != op {
		return errors.New("当前没有进行中的该 Git 操作，请刷新后重试")
	}
	ctxOp, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	if _, err := gitCommand(ctxOp, dir.Path, "-c", "core.hooksPath=/dev/null", op, "--abort").CombinedOutput(); err != nil {
		return errors.New("中止 Git 操作失败，请在项目目录核对状态")
	}
	return nil
}

func (s *Store) CheckoutRemoteBranch(ctx context.Context, directoryID int64, remoteRef string) error {
	if !strings.HasPrefix(remoteRef, "refs/remotes/") {
		return errors.New("请选择有效的远程跟踪分支")
	}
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
	if !gitBranchRefExists(ctx, dir.Path, remoteRef) {
		return errors.New("找不到所选远程分支，请刷新分支列表")
	}
	_, localName, ok := strings.Cut(strings.TrimPrefix(remoteRef, "refs/remotes/"), "/")
	if !ok || localName == "" || localName == "HEAD" {
		return errors.New("无法从远程引用解析本地分支名")
	}
	if gitBranchRefExists(ctx, dir.Path, "refs/heads/"+localName) {
		return errors.New("本地已存在同名分支 " + localName + "，请直接切换或重命名")
	}
	ctxOp, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	out, err := gitCommand(ctxOp, dir.Path,
		"-c", "core.hooksPath=/dev/null",
		"-c", "submodule.propagateBranches=false",
		"switch", "--no-recurse-submodules", "--track", "-c", localName, remoteRef,
	).CombinedOutput()
	if err == nil {
		return nil
	}
	if strings.Contains(string(out), "would be overwritten") {
		return errors.New("检出远程分支会覆盖本地文件，请先处理未跟踪或被忽略的文件")
	}
	return errors.New("检出远程分支失败，请检查工作区状态")
}

func (s *Store) DeleteLocalBranch(ctx context.Context, directoryID int64, branch string, force bool) error {
	name := localBranchName(branch)
	if name == "" || name == "HEAD" || name == "main" || name == "master" {
		return errors.New("默认主分支和当前特殊引用不支持在此删除")
	}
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
	if state.Branch == name {
		return errors.New("不能删除当前正在检出的分支")
	}
	if !gitBranchRefExists(ctx, dir.Path, "refs/heads/"+name) {
		return errors.New("本地找不到要删除的分支")
	}
	flag := "-d"
	if force {
		flag = "-D"
	}
	ctxOp, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	out, err := gitCommand(ctxOp, dir.Path, "-c", "core.hooksPath=/dev/null", "branch", flag, "--", name).CombinedOutput()
	if err == nil {
		return nil
	}
	if !force && strings.Contains(string(out), "not fully merged") {
		return errors.New("该分支尚有未合并的提交，如需强制删除请再次确认")
	}
	return errors.New("删除本地分支失败，请检查仓库状态")
}

func (s *Store) FetchVersionGit(ctx context.Context, versionID int64) ([]GitBatchFetchResult, error) {
	dirs, err := readRows(ctx, s.db, scanDirectory, `SELECT DISTINCT dir.id, dir.project_id, dir.path, dir.remote
		FROM directories dir JOIN deliveries d ON d.directory_id=dir.id
		JOIN requirements r ON r.id=d.requirement_id WHERE r.version_id=?`, versionID)
	if err != nil {
		return nil, err
	}
	results := make([]GitBatchFetchResult, len(dirs))
	var wg sync.WaitGroup
	jobs := make(chan int)
	for range min(len(dirs), 4) {
		wg.Go(func() {
			for i := range jobs {
				dir := dirs[i]
				unlock, lockErr := s.lockGitDirectory(dir.Path)
				if lockErr != nil {
					results[i] = GitBatchFetchResult{DirectoryID: dir.ID, Error: lockErr.Error()}
					continue
				}
				fetchErr := fetchOrigin(ctx, dir.Path)
				fetchedAt := gitFetchedAt(ctx, dir.Path)
				unlock()
				results[i] = GitBatchFetchResult{DirectoryID: dir.ID, FetchedAt: fetchedAt, Error: fetchErr}
			}
		})
	}
	for i := range dirs {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	return results, ctx.Err()
}
