package main

import (
	"context"
	"railmark/internal/gitops"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

type CommitPreview struct {
	Committer string   `json:"committer"`
	Token     string   `json:"token"`
	Branch    string   `json:"branch"`
	Head      string   `json:"head"`
	Author    string   `json:"author"`
	Files     []string `json:"files"`
}

func (g *GitOps) StagePaths(ctx context.Context, token string, paths []string, undo bool) error {
	action := "stage"
	if undo {
		action = "unstage"
	}
	_, err := g.write(ctx, token, GitChange{Kind: action}, paths, nil)
	return i18n.Display(err)
}

func (g *GitOps) PrepareCommit(ctx context.Context, token string) (CommitPreview, error) {
	var p CommitPreview
	_, err := g.write(ctx, token, GitChange{Kind: "review-index"}, nil, &p)
	return p, i18n.Display(err)
}

func (g *GitOps) indexWrite(ctx context.Context, v reviewed, c GitChange, paths []string, p *CommitPreview) (string, error) {
	if v.cloud || v.target.DirectoryID <= 0 || v.branch == "" || v.confirmDelete != "" {
		return "", i18n.New("请在已核实的桌面本地分支操作暂存区")
	}
	verify := func() error {
		b := v.target
		current, db, err := g.target(ctx, v.scope, b.ProjectID, b.DirectoryID, v.path)
		if err != nil || current.target != b || current.profile != v.profile {
			return staleGit
		}
		if v.delivery != nil {
			d := v.delivery
			branch, target, _, _, e := db.DeliveryBinding(ctx, d.RequirementID, b.ProjectID, b.DirectoryID, d.Group)
			if e != nil || branch != v.branch || branch != d.Branch || target != d.Target {
				return i18n.New("需求交付或绑定分支已变化，请重新核对")
			}
		}
		h, err := gitops.ReviewHash(ctx, v.path)
		if err != nil || h != v.hash {
			return staleGit
		}
		g.gitGuard().mu.Lock()
		defer g.gitGuard().mu.Unlock()
		if !g.gitGuard().valid(v) {
			return staleGit
		}
		return nil
	}
	switch c.Kind {
	case "stage", "unstage":
		return "", gitops.ChangeIndex(ctx, railmark.Directory{ID: v.target.DirectoryID, Path: v.path}, paths, c.Kind == "unstage", verify)
	case "review-index":
		if p == nil {
			return "", staleGit
		}
		plan, err := gitops.PlanIndex(ctx, v.path)
		if err != nil {
			return "", err
		}
		if err = verify(); err != nil {
			return "", err
		}
		v.commitTree = plan.Tree
		v.identity = plan.Identity
		g.gitGuard().mu.Lock()
		defer g.gitGuard().mu.Unlock()
		if !g.gitGuard().valid(v) {
			return "", staleGit
		}
		*p = CommitPreview{Token: g.gitGuard().issue(v), Branch: v.branch, Head: v.head, Author: plan.Author, Committer: plan.Committer, Files: plan.Files}
		return "", nil
	case "commit":
		if c.Ref != "" || v.commitTree == "" {
			return "", staleGit
		}
		return gitops.CommitTree(ctx, v.path, v.commitTree, v.head, c.Name, v.identity, verify)
	}
	return "", staleGit
}
