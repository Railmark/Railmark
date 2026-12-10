package railmark

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
)

type GitStashEntry struct {
	Ref     string `json:"ref"`
	Date    string `json:"date"`
	Message string `json:"message"`
}

var validStashRefPattern = regexp.MustCompile(`^stash@\{\d+\}$`)

func (s *Store) ListStashes(ctx context.Context, directoryID int64) ([]GitStashEntry, error) {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return nil, err
	}
	if issue := gitDirectoryIssue(ctx, dir.Path); issue != "" {
		return nil, errors.New(issue)
	}
	if _, err := git(ctx, dir.Path, "rev-parse", "--verify", "--quiet", "refs/stash"); err != nil {
		return []GitStashEntry{}, nil
	}
	out, err := git(ctx, dir.Path, "stash", "list", "--format=%gd%x00%aI%x00%gs")
	if err != nil {
		return nil, errors.New("无法读取暂存记录")
	}
	entries := []GitStashEntry{}
	for line := range strings.SplitSeq(out, "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		fields := strings.SplitN(line, "\x00", 3)
		if len(fields) == 3 {
			entries = append(entries, GitStashEntry{Ref: fields[0], Date: fields[1], Message: fields[2]})
		}
	}
	return entries, nil
}

func (s *Store) StashPush(ctx context.Context, directoryID int64, message string, includeUntracked bool) error {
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
	if state.InProgressOp != "" || state.Conflicted > 0 {
		return errors.New("当前存在未完成的合并或冲突，请先处理后再暂存")
	}
	if state.Staged == 0 && state.Unstaged == 0 && (!includeUntracked || state.Untracked == 0) {
		return errors.New("工作区没有需要暂存的改动")
	}

	msg := strings.TrimSpace(message)
	if msg == "" {
		msg = "railmark: 临时暂存"
	}
	args := []string{"-c", "core.hooksPath=/dev/null", "stash", "push"}
	if includeUntracked {
		args = append(args, "-u")
	}
	args = append(args, "-m", msg)
	ctxOp, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	out, err := gitCommand(ctxOp, dir.Path, args...).CombinedOutput()
	if err == nil {
		return nil
	}
	if ctxOp.Err() != nil {
		return errors.New("暂存改动超时，请核对工作区状态")
	}
	if strings.Contains(string(out), "No local changes") {
		return errors.New("工作区没有需要暂存的改动")
	}
	return errors.New("暂存工作区改动失败，请检查仓库权限")
}

func (s *Store) StashPop(ctx context.Context, directoryID int64, ref string) error {
	if !validStashRefPattern.MatchString(strings.TrimSpace(ref)) {
		return errors.New("无效的暂存引用")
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
	if state.InProgressOp != "" || state.Conflicted > 0 {
		return errors.New("当前存在未完成的合并或冲突，请先处理后再恢复暂存")
	}
	ctxOp, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	out, err := gitCommand(ctxOp, dir.Path, "-c", "core.hooksPath=/dev/null", "stash", "pop", "--", ref).CombinedOutput()
	if err == nil {
		return nil
	}
	if ctxOp.Err() != nil {
		return errors.New("恢复暂存超时，请核对工作区状态")
	}
	msg := string(out)
	if strings.Contains(msg, "CONFLICT") {
		return errors.New("恢复暂存产生冲突，已保留暂存记录，请在工作区解决冲突")
	}
	if strings.Contains(msg, "would be overwritten") {
		return errors.New("恢复暂存会覆盖当前未提交改动，请先清理或提交当前改动")
	}
	return errors.New("恢复暂存失败，请确认该暂存记录仍存在")
}
