package railmark

import (
	"context"
	"errors"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const gitFetchTimeout = 2 * time.Minute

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
				result[i] = inspectDeliveryGit(ctx, t.value, t.path, t.branch, t.base)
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

func inspectDeliveryGit(ctx context.Context, value DeliveryGit, path, branch, base string) DeliveryGit {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if value.Issue = gitDirectoryIssue(ctx, path); value.Issue != "" {
		return value
	}
	value.FetchedAt = gitFetchedAt(ctx, path)
	base = strings.TrimSpace(base)
	if base == "" {
		return value
	}
	head := "HEAD"
	if name := localBranchName(branch); name != "" {
		head = "refs/heads/" + name
		if !gitBranchRefExists(ctx, path, head) {
			value.Issue = "本地找不到需求绑定分支 " + name
			return value
		}
	} else if _, err := git(ctx, path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"); err != nil {
		value.Issue = "当前分支还没有提交"
		return value
	}
	label, ref := resolveTargetBranch(ctx, path, base)
	if ref == "" {
		value.Issue = "本地和 origin 都找不到目标合入分支 " + base
		return value
	}
	out, err := git(ctx, path, "rev-list", "--count", ref+".."+head, "--")
	count, convErr := strconv.Atoi(gitLine(out))
	if err != nil || convErr != nil {
		value.Issue = "无法计算相对目标分支的未合并提交"
		return value
	}
	value.UnmergedCount, value.UnmergedBase = count, label
	return value
}

// resolveTargetBranch 先找 origin/目标分支，找不到再退回本地目标分支。
func resolveTargetBranch(ctx context.Context, path, base string) (string, string) {
	name := strings.TrimPrefix(base, "refs/heads/")
	name = strings.TrimPrefix(name, "refs/remotes/")
	name = strings.TrimPrefix(name, "origin/")
	if name == "" {
		return "", ""
	}
	if remote := "refs/remotes/origin/" + name; gitBranchRefExists(ctx, path, remote) {
		return "origin/" + name, remote
	}
	if local := "refs/heads/" + name; gitBranchRefExists(ctx, path, local) {
		return name, local
	}
	return "", ""
}

// gitFetchedAt 读取 FETCH_HEAD 的修改时间，即这个工作区上一次 git fetch 的时间；从没拉取过时为空。
func gitFetchedAt(ctx context.Context, path string) string {
	out, err := git(ctx, path, "rev-parse", "--path-format=absolute", "--git-path", "FETCH_HEAD")
	if err != nil {
		return ""
	}
	info, err := os.Stat(gitLine(out))
	if err != nil {
		return ""
	}
	return info.ModTime().UTC().Format(time.RFC3339)
}

// RefreshGit 先从 origin 拉取一次远程记录（只更新远程跟踪分支，不动本地分支和工作区），再读取 Git 状态。
// 拉取失败不算错误，结果里的 FetchError 说明显示的是本地记录。
func (s *Store) RefreshGit(ctx context.Context, directoryID int64, base string) (GitSnapshot, error) {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return GitSnapshot{}, err
	}
	unlock, err := s.lockGitDirectory(dir.Path)
	if err != nil {
		return GitSnapshot{}, err
	}
	defer unlock()
	fetchError := fetchOrigin(ctx, dir.Path)
	state := InspectGit(ctx, dir, base, true)
	if state.Issue == "" {
		state.FetchError = fetchError
	}
	return state, nil
}

func fetchOrigin(ctx context.Context, path string) string {
	probe, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	if gitDirectoryIssue(probe, path) != "" {
		return ""
	}
	if _, err := git(probe, path, "remote", "get-url", "origin"); err != nil {
		return "没有名为 origin 的远端，显示的是本地记录"
	}
	ctx, cancelFetch := context.WithTimeout(ctx, gitFetchTimeout)
	defer cancelFetch()
	err := gitCommand(ctx, path, "fetch", "--no-tags", "--no-recurse-submodules", "origin").Run()
	if err == nil {
		return ""
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return "拉取远端超时，显示的是本地记录"
	}
	return "拉取远端失败，显示的是本地记录"
}
