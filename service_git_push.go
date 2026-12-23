package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

type DeliveryContext struct {
	RequirementID int64  `json:"requirementId"`
	Group         string `json:"group"`
	Branch        string `json:"branch"`
	Target        string `json:"target"`
}
type PushPreview struct {
	Token   string `json:"token"`
	Source  string `json:"source"`
	Target  string `json:"target"`
	Head    string `json:"head"`
	Remote  string `json:"remote"`
	Address string `json:"address"`
	Path    string `json:"path"`
}

type pushIntent struct {
	base     string
	target   string
	choice   string
	revision int64
}

func (s *gitGuard) issue(v reviewed) string {
	if s.tickets == nil || len(s.tickets) >= 256 {
		s.tickets = map[string]reviewed{}
	}
	var random [24]byte
	rand.Read(random[:])
	token := hex.EncodeToString(random[:])
	s.tickets[token] = v
	return token
}
func (g *GitOps) ReviewGit(ctx context.Context, scope string, projectID, dirID int64, path, base string) (GitReview, error) {
	return i18n.Result(g.review(ctx, scope, projectID, dirID, path, base, nil))
}
func (g *GitOps) ReviewDeliveryGit(ctx context.Context, scope string, projectID, dirID int64, path, base string, input DeliveryContext) (GitReview, error) {
	return i18n.Result(g.review(ctx, scope, projectID, dirID, path, base, &input))
}

func (v reviewed) destination(ctx context.Context, db *railmark.Store, choice string) (pushIntent, error) {
	var p pushIntent
	if v.cloud || v.target.DirectoryID <= 0 {
		return p, i18n.New("无法从本机核实该工作区的写权限，请在受信任的 Git 客户端操作")
	}
	if v.head == "" || v.branch == "" {
		return p, i18n.New("请先检出已提交的本地分支")
	}
	raw := ""
	if d := v.delivery; d != nil {
		source, target, base, revision, err := db.DeliveryBinding(ctx, d.RequirementID, v.target.ProjectID, v.target.DirectoryID, d.Group)
		if err != nil || source != d.Branch || target != d.Target || source == "" || model.LocalBranchName(source) != v.branch {
			return p, i18n.New("交付不可用或绑定与检出不一致，请重新核对需求")
		}
		p.revision, p.base = revision, base
		raw = target
	}
	target, err := gitops.PushDestination(ctx, v.path, v.branch, raw, choice)
	if err != nil {
		return p, err
	}
	p.target, p.choice = target, choice
	return p, nil
}

func (g *GitOps) PreparePush(ctx context.Context, token, choice string) (PushPreview, error) {
	var out PushPreview
	s := g.gitGuard()
	s.mu.Lock()
	v, ok := s.tickets[token]
	s.mu.Unlock()
	if !ok || v.push != nil || v.commitTree != "" || v.confirmDelete != "" || v.cloud {
		return out, i18n.Display(staleGit)
	}
	current, db, err := g.target(ctx, v.scope, v.target.ProjectID, v.target.DirectoryID, v.path)
	if err != nil || current.target != v.target || current.profile != v.profile {
		return out, i18n.Display(staleGit)
	}
	intent, err := v.destination(ctx, db, choice)
	if err != nil {
		return out, i18n.Display(err)
	}
	if err = gitops.VerifyOrigin(ctx, v.path, "push", v.branch); err != nil {
		return out, i18n.Display(err)
	}
	if err = gitops.CheckHooks(ctx, v.path, "pre-push"); err != nil {
		return out, i18n.Display(err)
	}
	address := gitops.RemoteURL(ctx, v.path)
	hash, err := gitops.ReviewHash(ctx, v.path)
	if address == "" || err != nil || hash != v.hash {
		return out, i18n.Display(staleGit)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.valid(v) || s.tickets[token] != v {
		return out, i18n.Display(staleGit)
	}
	v.push = &intent
	return PushPreview{Token: s.issue(v), Source: v.branch, Head: v.head, Target: intent.target, Address: address, Path: v.path, Remote: "origin"}, nil
}
func (v reviewed) executePush(ctx context.Context, store *railmark.Store, dir railmark.Directory, locker *gitops.Locker, c GitChange) error {
	if v.push == nil || c.Name != v.branch || c.Ref != v.push.target || c.Force {
		return staleGit
	}
	again, err := v.destination(ctx, store, v.push.choice)
	if err != nil || again != *v.push {
		return staleGit
	}
	return gitops.PushReviewed(ctx, dir, locker, v.branch, again.target, v.head)
}
