package gitops

import (
	"context"
	"errors"
	"strings"

	"railmark/internal/model"
)

func ListBranches(ctx context.Context, path string) ([]model.GitBranch, string) {
	branches := []model.GitBranch{}
	out, err := Run(ctx, path, "for-each-ref", "--sort=refname", "--format=%(refname)%09%(symref)", "refs/heads/", "refs/remotes/")
	if err != nil {
		return branches, "无法读取本地分支列表"
	}
	for line := range strings.SplitSeq(out, "\n") {
		ref, target, ok := strings.Cut(line, "\t")
		if !ok || target != "" {
			continue
		}
		prefix := "refs/heads/"
		remote := strings.HasPrefix(ref, "refs/remotes/")
		if remote {
			prefix = "refs/remotes/"
		}
		branches = append(branches, model.GitBranch{Ref: ref, Name: strings.TrimPrefix(ref, prefix), Remote: remote})
	}
	return branches, ""
}

func ReadBranches(ctx context.Context, dir model.Directory) ([]model.GitBranch, error) {
	if issue := DirectoryIssue(ctx, dir.Path); issue != "" {
		return nil, errors.New(issue)
	}
	branches, issue := ListBranches(ctx, dir.Path)
	if issue != "" {
		return nil, errors.New(issue)
	}
	return branches, nil
}

func CreateBranch(ctx context.Context, dir model.Directory, locker *Locker, name, startRef string) error {
	unlock, err := locker.Lock(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()
	if issue := DirectoryIssue(ctx, dir.Path); issue != "" {
		return errors.New(issue)
	}
	name = strings.TrimSpace(name)
	if name == "" || name == "HEAD" || strings.HasPrefix(name, "-") || strings.HasPrefix(name, "refs/") {
		return errors.New("请填写有效的 Git 分支名称")
	}
	newRef := "refs/heads/" + name
	if _, err := Run(ctx, dir.Path, "check-ref-format", newRef); err != nil {
		return errors.New("请填写有效的 Git 分支名称")
	}
	if !strings.HasPrefix(startRef, "refs/heads/") && !strings.HasPrefix(startRef, "refs/remotes/") {
		return errors.New("请选择本地分支或远程跟踪分支作为起点")
	}
	hash, err := Run(ctx, dir.Path, "show-ref", "--verify", "--hash", "--", startRef)
	if err != nil {
		return errors.New("找不到所选起点，请重新打开分支列表")
	}

	if err := CheckHooks(ctx, dir.Path, "reference-transaction"); err != nil {
		return err
	}
	_, err = Run(ctx, dir.Path, "-c", "submodule.propagateBranches=false",
		"branch", "--no-track", "--", name, Line(hash))
	if err == nil {
		return nil
	}
	if _, exists := Run(ctx, dir.Path, "show-ref", "--verify", "--quiet", "--", newRef); exists == nil {
		return errors.New("本地已存在同名分支，请从已有分支中选择")
	}
	return errors.New("无法创建分支，请检查分支名称和仓库写入权限")
}

// ResolveTargetBranch 先找 origin/目标分支，找不到再退回本地目标分支。
func ResolveTargetBranch(ctx context.Context, path, base string) (string, string) {
	name := strings.TrimSpace(base)
	switch {
	case strings.HasPrefix(name, "refs/heads/"):
		name = strings.TrimPrefix(name, "refs/heads/")
	case strings.HasPrefix(name, "refs/remotes/origin/"):
		name = strings.TrimPrefix(name, "refs/remotes/origin/")
	case strings.HasPrefix(name, "refs/"):
		return "", ""
	default:
		name = strings.TrimPrefix(name, "origin/")
	}
	if name == "" {
		return "", ""
	}
	if remote := "refs/remotes/origin/" + name; BranchRefExists(ctx, path, remote) {
		return "origin/" + name, remote
	}
	if local := "refs/heads/" + name; BranchRefExists(ctx, path, local) {
		return name, local
	}
	return "", ""
}

type ComparisonRef struct {
	Ref string `json:"ref"`
	OID string `json:"oid"`
}

// Only the standard origin mapping is supported. Custom mappings, symbolic
// aliases and non-commit objects do not establish this correspondence.
func ComparisonRefs(ctx context.Context, path, source, target, head string) []ComparisonRef {
	mapping, err := Run(ctx, path, "config", "--get-all", "remote.origin.fetch")
	if err != nil || strings.TrimPrefix(Line(mapping), "+") != "refs/heads/*:refs/remotes/origin/*" {
		return nil
	}
	local, tracking := "refs/heads/"+source, "refs/remotes/origin/"+target
	rows, err := Run(ctx, path, "for-each-ref", "--format=%(refname)%09%(objectname)%09%(objecttype)%09%(symref)", local, tracking)
	if err != nil {
		return nil
	}
	var refs []ComparisonRef
	for line := range strings.Lines(rows) {
		fields := strings.Split(Line(line), "\t")
		if len(fields) != 4 || fields[0] != local && fields[0] != tracking || fields[1] != head || fields[2] != "commit" || fields[3] != "" {
			return nil
		}
		refs = append(refs, ComparisonRef{fields[0], fields[1]})
	}
	return refs
}
