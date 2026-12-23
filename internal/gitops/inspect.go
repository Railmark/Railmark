package gitops

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

func Inspect(ctx context.Context, d model.Directory, base string, details bool) model.GitSnapshot {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	state := model.GitSnapshot{
		DirectoryID: d.ID, CheckedAt: model.Stamp(), Commits: []model.GitCommit{},
		ReleaseCommits: []model.GitCommit{}, Branches: []model.GitBranch{},
	}
	if state.Issue = i18n.ErrorText(directoryIssue(ctx, d.Path)); state.Issue != "" {
		return state
	}
	state.InProgressOp = detectInProgressOp(ctx, d.Path)
	if err := CheckFilters(ctx, d.Path); err != nil {
		state.Issue = i18n.ErrorText(err)
		// No status, worktree diff or clean/smudge invocation in this mode.
		state.Branches, state.BranchesIssue = ListBranches(ctx, d.Path)
		if name, e := Run(ctx, d.Path, "symbolic-ref", "--quiet", "HEAD"); e == nil {
			state.Branch = strings.TrimPrefix(Line(name), "refs/heads/")
		}
		if oid, e := Run(ctx, d.Path, "rev-parse", "--verify", "HEAD^{commit}"); e == nil {
			state.Head = Line(oid)
			state.Commits, state.MoreCommits, err = commits(ctx, d.Path, state.Head, HistoryLimit, 0)
			if err != nil {
				state.HistoryIssue = i18n.Text("无法读取提交历史")
			}
		}
		return state
	}
	status, err := Run(ctx, d.Path, "status", "--branch", "--porcelain=v2", "--no-renames", "--untracked-files=normal", "-z")
	if err != nil {
		state.Issue = i18n.Text("无法读取 Git 工作区状态")
		return state
	}

	parseGitStatus(status, &state)
	if state.Branch != "" {
		if out, err := Run(ctx, d.Path, "rev-parse", "--symbolic-full-name", "@{push}"); err == nil {
			target := Line(out)
			state.PushTarget = strings.TrimPrefix(strings.TrimPrefix(target, "refs/remotes/"), "refs/heads/")
		}
	}
	if !details {
		return state
	}

	if state.InProgressOp != "" {
		if err := checkAbortOperation(ctx, d.Path, state.InProgressOp); err != nil {
			state.AbortIssue = i18n.ErrorText(err)
		} else {
			state.AbortAllowed = true
		}
	}
	state.StashCount = countGitStashes(ctx, d.Path)
	state.Remote = RemoteURL(ctx, d.Path)
	state.Branches, state.BranchesIssue = ListBranches(ctx, d.Path)
	if state.Head != "" {
		state.Commits, state.MoreCommits, err = commits(ctx, d.Path, state.Head, HistoryLimit, 0)
		if err != nil {
			state.HistoryIssue = i18n.Text("无法读取当前分支的提交")
		}
	}
	if base != "" {
		comparison := compareGitHistory(ctx, d.Path, state.Head, base)
		state.ReleaseBase, state.ReleaseCommits, state.MoreRelease, state.BaseIssue =
			comparison.Base, comparison.Commits, comparison.More, comparison.Issue
	}
	return state
}

func parseGitStatus(output string, state *model.GitSnapshot) {
	for record := range strings.SplitSeq(output, "\x00") {
		switch {
		case strings.HasPrefix(record, "# branch.head "):
			if branch := strings.TrimPrefix(record, "# branch.head "); branch != "(detached)" {
				state.Branch = branch
			}
		case strings.HasPrefix(record, "# branch.oid "):
			if head := strings.TrimPrefix(record, "# branch.oid "); head != "(initial)" {
				state.Head = head
			}
		case strings.HasPrefix(record, "# branch.upstream "):
			state.Upstream = strings.TrimPrefix(record, "# branch.upstream ")
		case strings.HasPrefix(record, "# branch.ab "):
			n, _ := fmt.Sscanf(strings.TrimPrefix(record, "# branch.ab "), "+%d -%d", &state.Ahead, &state.Behind)
			state.TrackingKnown = n == 2
		case strings.HasPrefix(record, "1 ") && len(record) > 3:
			if record[2] != '.' {
				state.Staged++
			}
			if record[3] != '.' {
				state.Unstaged++
			}
		case strings.HasPrefix(record, "? "):
			state.Untracked++
		case strings.HasPrefix(record, "u "):
			state.Conflicted++
		}
	}
}

func compareGitHistory(ctx context.Context, path, head, base string) model.GitComparison {
	result := model.GitComparison{Commits: []model.GitCommit{}}
	if head == "" {
		result.Issue = i18n.Text("当前分支还没有提交")
		return result
	}

	label, ref := ResolveTargetBranch(ctx, path, base)
	if ref == "" {
		result.Issue = i18n.Text("本地和 origin 都找不到目标合入分支 %s", base)
		return result
	}
	output, err := Run(ctx, path, "rev-parse", "--verify", "--end-of-options", ref+"^{commit}")
	if err != nil {
		result.Issue = i18n.Text("本地和 origin 都找不到目标合入分支 %s", base)
		return result
	}
	baseHash := Line(output)
	items, more, err := commits(ctx, path, baseHash+".."+head, HistoryLimit, 0)
	if err != nil {
		result.Issue = i18n.Text("无法读取相对目标分支的提交")
		return result
	}
	return model.GitComparison{Base: baseHash, BaseLabel: label, Commits: items, More: more}
}

func detectInProgressOp(ctx context.Context, path string) string {
	out, err := Run(ctx, path, "rev-parse", "--absolute-git-dir")
	if err != nil {
		return ""
	}
	gitDir := Line(out)
	checks := []struct{ marker, op string }{
		{"rebase-merge", "rebase"},
		{"rebase-apply", "rebase"},
		{"CHERRY_PICK_HEAD", "cherry-pick"},
		{"REVERT_HEAD", "revert"},
		{"MERGE_HEAD", "merge"},
	}
	for _, item := range checks {
		if _, err := os.Lstat(filepath.Join(gitDir, item.marker)); err == nil {
			return item.op
		}
	}
	return ""
}

func countGitStashes(ctx context.Context, path string) int {
	if _, err := Run(ctx, path, "rev-parse", "--verify", "--quiet", "refs/stash"); err != nil {
		return 0
	}
	out, err := Run(ctx, path, "stash", "list", "--format=%gd")
	if err != nil {
		return 0
	}
	count := 0
	for line := range strings.SplitSeq(out, "\n") {
		if strings.TrimSpace(line) != "" {
			count++
		}
	}
	return count
}

func commits(ctx context.Context, path, revision string, limit, offset int) ([]model.GitCommit, bool, error) {
	out, err := Run(ctx, path, "log", "--no-show-signature", "--no-ext-diff", "--no-textconv", "-n", strconv.Itoa(limit+1), "--skip="+strconv.Itoa(offset), "-z",
		"--format=%H%x00%h%x00%aI%x00%an%x00%s%x00%b%x00%p", revision, "--")
	items := []model.GitCommit{}
	if err != nil {
		return items, false, err
	}
	const fieldsPerCommit = 7
	for fields := strings.Split(out, "\x00"); len(fields) > fieldsPerCommit; fields = fields[fieldsPerCommit:] {
		if len(items) == limit {
			return items, true, nil
		}
		items = append(items, model.GitCommit{
			FullHash: fields[0], Hash: fields[1], Date: fields[2], Author: fields[3],
			Subject: fields[4], Body: strings.TrimSpace(fields[5]), Parents: fields[6],
		})
	}
	return items, false, nil
}
