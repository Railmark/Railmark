package gitops

import (
	"context"
	"encoding/hex"
	"errors"
	"strings"

	"railmark/internal/model"
)

const HistoryLimit = 40

func ReadHistory(ctx context.Context, d model.Directory, ref, base string) (model.GitHistory, error) {
	if !strings.HasPrefix(ref, "refs/heads/") && !strings.HasPrefix(ref, "refs/remotes/") {
		return model.GitHistory{}, errors.New("请选择本地分支或远程跟踪分支")
	}
	if issue := DirectoryIssue(ctx, d.Path); issue != "" {
		return model.GitHistory{}, errors.New(issue)
	}
	hash, err := Run(ctx, d.Path, "show-ref", "--verify", "--hash", "--", ref)
	if err != nil {
		return model.GitHistory{}, errors.New("本地找不到该分支，请刷新分支列表")
	}
	history := model.GitHistory{Head: Line(hash)}
	history.Commits, history.More, err = commits(ctx, d.Path, history.Head, HistoryLimit, 0)
	if err != nil {
		return model.GitHistory{}, errors.New("无法读取该分支的提交")
	}
	if base != "" {
		comparison := compareGitHistory(ctx, d.Path, history.Head, base)
		history.Comparison = &comparison
	}
	return history, nil
}

// ReadHistoryPage uses the original commit IDs so moving a branch cannot shift page boundaries.
func ReadHistoryPage(ctx context.Context, d model.Directory, head, exclude string, offset int) (model.GitHistory, error) {
	if !validObjectID(head) || exclude != "" && !validObjectID(exclude) || offset < 0 {
		return model.GitHistory{}, errors.New("无效的提交历史分页参数")
	}
	if issue := DirectoryIssue(ctx, d.Path); issue != "" {
		return model.GitHistory{}, errors.New(issue)
	}
	revision := head
	if exclude != "" {
		revision = exclude + ".." + head
	}
	items, more, err := commits(ctx, d.Path, revision, HistoryLimit, offset)
	if err != nil {
		return model.GitHistory{}, errors.New("无法读取更早的提交，请重试或重新核对 Git")
	}
	return model.GitHistory{Head: head, Commits: items, More: more}, nil
}

func validObjectID(value string) bool {
	if len(value) != 40 && len(value) != 64 {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}
