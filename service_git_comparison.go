package main

import (
	"context"
	"railmark/internal/gitops"
	"strings"
)

// This only attests to local refs, never to the current state of a forge.
type LocalComparison struct {
	Base   string                 `json:"base"`
	Source string                 `json:"source"`
	Target string                 `json:"target"`
	Head   string                 `json:"head"`
	Remote string                 `json:"remote"`
	Refs   []gitops.ComparisonRef `json:"refs"`
}

func (g *GitOps) Comparison(ctx context.Context, scope string, projectID, directoryID int64, path string, input DeliveryContext) (LocalComparison, error) {
	var empty LocalComparison
	v, db, err := g.target(ctx, scope, projectID, directoryID, path)
	if err != nil || v.cloud || directoryID <= 0 {
		return empty, staleGit
	}
	if input.RequirementID > 0 {
		v.delivery = &input
	} else if input != (DeliveryContext{}) {
		return empty, staleGit
	}
	ref, e := gitops.Run(ctx, path, "symbolic-ref", "--quiet", "HEAD")
	if e != nil || !strings.HasPrefix(ref, "refs/heads/") {
		return empty, staleGit
	}
	v.branch = strings.TrimPrefix(gitops.Line(ref), "refs/heads/")
	head, e := gitops.Run(ctx, path, "rev-parse", "--verify", "HEAD^{commit}")
	if e != nil {
		return empty, staleGit
	}
	v.head = gitops.Line(head)
	intent, err := v.destination(ctx, db, "")
	if err != nil || gitops.VerifyOrigin(ctx, path, "push", v.branch) != nil {
		return empty, staleGit
	}
	refs := gitops.ComparisonRefs(ctx, path, v.branch, intent.target, v.head)
	if len(refs) != 2 {
		return empty, staleGit
	}
	remote := gitops.RemoteURL(ctx, path)
	// Changing origin leaves stale tracking refs in place. Require the
	// registered repository even when every local object ID still matches.
	registered, e := db.Directory(ctx, directoryID)
	if e != nil || registered.Remote != remote {
		return empty, staleGit
	}
	current, store, err := g.target(ctx, scope, projectID, directoryID, path)
	if err != nil || current.target != v.target || current.profile != v.profile || store != db || remote == "" {
		return empty, staleGit
	}
	return LocalComparison{Base: intent.base, Source: v.branch, Target: intent.target, Head: v.head, Remote: remote, Refs: refs}, nil
}
