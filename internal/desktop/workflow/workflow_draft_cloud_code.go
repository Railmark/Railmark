package workflow

import (
	"context"
	"path/filepath"
	"strings"

	"railmark/internal/automation/evidence"
	"railmark/internal/automation/workspace"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
	"railmark/lib/i18n"
)

const maxCloudDraftRepoTargets = 6

func (a *Automation) prepareCloudDraftCode(ctx context.Context, req WorkflowDraftRequest, src cloud.Source) (context.Context, func(), []evidence.Location, []evidence.DeliverySummary, string, string, func(context.Context) error, error) {
	noop := func() {}
	var cleanups []func()
	cleanupAll := func() {
		for i := len(cleanups) - 1; i >= 0; i-- {
			cleanups[i]()
		}
	}
	fail := func(err error) (context.Context, func(), []evidence.Location, []evidence.DeliverySummary, string, string, func(context.Context) error, error) {
		cleanupAll()
		return ctx, noop, nil, nil, "", "", nil, err
	}
	if a.desk == nil || req.GitScope == "" || req.CloudTeamID <= 0 || req.Revision <= 0 {
		return fail(i18n.New("云端代码定位参数无效"))
	}
	type summaryKey struct {
		projectID, dirID int64
		group, branch    string
	}
	type repoBranchKey struct{ dir, branch string }
	verified := make([]git.VerifiedRepo, 0, len(req.Targets))
	repoTargets := make([]workspace.RepoTarget, 0, min(len(req.Targets), maxCloudDraftRepoTargets))
	summaries := make([]evidence.DeliverySummary, 0, len(req.Targets))
	seenBindings := make(map[[2]int64]bool, len(req.Targets))
	seenSummaries := make(map[summaryKey]bool, len(req.Targets))
	seenRepoTargets := make(map[repoBranchKey]bool, min(len(req.Targets), maxCloudDraftRepoTargets))
	for _, t := range req.Targets {
		branch, group := strings.TrimSpace(t.Branch), strings.TrimSpace(t.Group)
		if t.ProjectID <= 0 || t.DirectoryID <= 0 || branch == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
			return fail(i18n.New("云端交付目标或分支无效"))
		}
		v, err := a.git.VerifyCloudBinding(ctx, req.GitScope, t.ProjectID, t.DirectoryID)
		if err != nil {
			return fail(err)
		}
		bindKey := [2]int64{t.ProjectID, t.DirectoryID}
		if !seenBindings[bindKey] {
			seenBindings[bindKey] = true
			cctx, cancel, err := a.git.WatchBinding(ctx, req.GitScope, v.Binding)
			if err != nil {
				return fail(err)
			}
			ctx = cctx
			cleanups = append(cleanups, cancel)
			verified = append(verified, v)
		}
		sumKey := summaryKey{t.ProjectID, t.DirectoryID, group, branch}
		if !seenSummaries[sumKey] {
			seenSummaries[sumKey] = true
			summaries = append(summaries, evidence.DeliverySummary{Project: v.Repo.ProjectName, Group: group, Branch: branch})
		}
		rbKey := repoBranchKey{v.Repo.Directory.Path, branch}
		if !seenRepoTargets[rbKey] && len(repoTargets) < maxCloudDraftRepoTargets {
			seenRepoTargets[rbKey] = true
			repoTargets = append(repoTargets, workspace.RepoTarget{
				Project: v.Repo.ProjectName, Directory: v.Repo.Directory.Path, Branch: branch, Group: group,
			})
		}
	}
	bases, err := workspace.ProbeBranches(ctx, repoTargets)
	if err != nil {
		return fail(err)
	}
	guard := func(c context.Context) error {
		if c.Err() != nil {
			return c.Err()
		}
		for _, initial := range verified {
			now, err := a.git.VerifyCloudBinding(c, req.GitScope, initial.Binding.ProjectID, initial.Binding.DirectoryID)
			if err != nil || now.Binding != initial.Binding || now.Repo.Directory.Path != initial.Repo.Directory.Path || now.Repo.Identity != initial.Repo.Identity {
				return desktop.ErrStaleGit
			}
		}
		return workspace.CheckBranches(c, repoTargets, bases)
	}
	if err := guard(ctx); err != nil {
		return fail(err)
	}
	activeTargets := make([]workspace.RepoTarget, 0, len(repoTargets))
	for _, t := range repoTargets {
		if bases[t.Directory+"\x00"+t.Branch] != "" {
			activeTargets = append(activeTargets, t)
		}
	}
	settings := loadCodeSettings(verified[0].Dir)
	var codeLocs []evidence.Location
	if settings.TokenSave.Enabled && len(activeTargets) > 0 {
		evReq := evidence.Request{
			RequirementID: req.RequirementID, Title: src.Title, Scope: src.Scope,
			Acceptance: src.Acceptance, Implementation: src.Implementation, Children: src.Children, Deliveries: summaries,
		}
		codeLocs, _, err = workspace.LocateTargets(ctx, filepath.Join(verified[0].Dir, "automation"), settings.TokenSave.Binary, activeTargets, bases, evReq, guard)
		if err != nil {
			return fail(err)
		}
		if len(repoTargets) > 1 && len(activeTargets) == 1 {
			for i := range codeLocs {
				if codeLocs[i].Project == "" {
					codeLocs[i].Project = activeTargets[0].Project
				}
			}
		}
	}
	return ctx, cleanupAll, codeLocs, summaries, verified[0].Dir, verified[0].Profile, guard, nil
}
