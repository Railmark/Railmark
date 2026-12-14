package railmark

import (
	"context"
	"sync"

	"railmark/internal/gitops"
	"railmark/internal/store/project"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
)

func (s *Store) GitOverview(ctx context.Context, versionID int64) ([]GitSnapshot, error) {
	dirs, err := sqlite.ReadRows(ctx, s.db, workspace.ScanDirectory, `SELECT DISTINCT dir.id, dir.project_id, dir.path, dir.remote
        FROM directories dir JOIN deliveries d ON d.directory_id=dir.id
        JOIN requirements r ON r.id=d.requirement_id WHERE r.version_id=?`, versionID)
	if err != nil {
		return nil, err
	}
	result := make([]GitSnapshot, len(dirs))
	var wg sync.WaitGroup
	jobs := make(chan int)
	for range min(len(dirs), 4) {
		wg.Go(func() {
			for i := range jobs {
				result[i] = gitops.Inspect(ctx, dirs[i], "", false)
			}
		})
	}
	for i := range dirs {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	return result, ctx.Err()
}

// DeliveryGit 按交付计算未合并数：绑定开发分支（未绑定时用当前检出）对比 origin/目标分支，远端没有时退回本地目标分支。
// 只读本地已有的 Git 记录，不访问远端。
func (s *Store) DeliveryGit(ctx context.Context, versionID int64) ([]DeliveryGit, error) {
	type target struct {
		value        DeliveryGit
		path, branch string
		base         string
	}
	rows, err := s.db.QueryContext(ctx, `SELECT d.requirement_id, d.directory_id, d.group_name, dir.path, d.branch, d.base_branch
		FROM deliveries d JOIN requirements r ON r.id=d.requirement_id JOIN directories dir ON dir.id=d.directory_id
		WHERE r.version_id=? ORDER BY d.requirement_id, d.directory_id, d.group_name`, versionID)
	if err != nil {
		return nil, err
	}
	targets := []target{}
	for rows.Next() {
		var t target
		if err := rows.Scan(&t.value.RequirementID, &t.value.DirectoryID, &t.value.Group, &t.path, &t.branch, &t.base); err != nil {
			rows.Close()
			return nil, err
		}
		targets = append(targets, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	result := make([]DeliveryGit, len(targets))
	var wg sync.WaitGroup
	jobs := make(chan int)
	for range min(len(targets), 4) {
		wg.Go(func() {
			for i := range jobs {
				t := targets[i]
				result[i] = gitops.InspectDelivery(ctx, t.value, t.path, t.branch, t.base)
			}
		})
	}
	for i := range targets {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	return result, ctx.Err()
}

// RefreshGit 先从 origin 拉取一次远程记录（只更新远程跟踪分支，不动本地分支和工作区），再读取 Git 状态。
// 拉取失败不算错误，结果里的 FetchError 说明显示的是本地记录。
func (s *Store) RefreshGit(ctx context.Context, directoryID int64, base string) (GitSnapshot, error) {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return GitSnapshot{}, err
	}
	unlock, err := s.gitLocker.Lock(dir.Path)
	if err != nil {
		return GitSnapshot{}, err
	}
	defer unlock()
	fetchError := gitops.FetchOrigin(ctx, dir.Path)
	state := gitops.Inspect(ctx, dir, base, true)
	if state.Issue == "" {
		state.FetchError = fetchError
	}
	return state, nil
}

func (s *Store) FetchVersionGit(ctx context.Context, versionID int64) ([]GitBatchFetchResult, error) {
	dirs, err := sqlite.ReadRows(ctx, s.db, workspace.ScanDirectory, `SELECT DISTINCT dir.id, dir.project_id, dir.path, dir.remote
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
				results[i] = gitops.FetchDirectory(ctx, dirs[i], &s.gitLocker)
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

func (s *Store) GitBranches(ctx context.Context, directoryID int64, path string) ([]GitBranch, error) {
	dir, err := project.ResolveDirectory(ctx, s.db, directoryID, path)
	if err != nil {
		return nil, err
	}
	return gitops.ReadBranches(ctx, dir)
}

func (s *Store) CreateGitBranch(ctx context.Context, directoryID int64, path, name, startRef string) error {
	dir, err := project.ResolveDirectory(ctx, s.db, directoryID, path)
	if err != nil {
		return err
	}
	return gitops.CreateBranch(ctx, dir, &s.gitLocker, name, startRef)
}

func (s *Store) OperateGitBranch(ctx context.Context, directoryID int64, action, ref, branch, upstream string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.OperateBranch(ctx, dir, &s.gitLocker, action, ref, branch, upstream)
}

func (s *Store) CreateAndCheckoutBranch(ctx context.Context, directoryID int64, branch, baseBranch string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.CreateAndCheckoutBranch(ctx, dir, &s.gitLocker, branch, baseBranch)
}

func (s *Store) PushGitBranch(ctx context.Context, directoryID int64, branch, pushTarget string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.PushBranch(ctx, dir, &s.gitLocker, branch, pushTarget)
}

func (s *Store) AbortGitOperation(ctx context.Context, directoryID int64, op string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.AbortOperation(ctx, dir, &s.gitLocker, op)
}

func (s *Store) CheckoutRemoteBranch(ctx context.Context, directoryID int64, remoteRef string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.CheckoutRemoteBranch(ctx, dir, &s.gitLocker, remoteRef)
}

func (s *Store) DeleteLocalBranch(ctx context.Context, directoryID int64, branch string, force bool) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.DeleteLocalBranch(ctx, dir, &s.gitLocker, branch, force)
}

func (s *Store) ListStashes(ctx context.Context, directoryID int64) ([]GitStashEntry, error) {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return nil, err
	}
	return gitops.ListStashes(ctx, dir)
}

func (s *Store) StashPush(ctx context.Context, directoryID int64, message string, includeUntracked bool) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.StashPush(ctx, dir, &s.gitLocker, message, includeUntracked)
}

func (s *Store) StashPop(ctx context.Context, directoryID int64, ref string) error {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return gitops.StashPop(ctx, dir, &s.gitLocker, ref)
}
