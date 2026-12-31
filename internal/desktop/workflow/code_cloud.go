package workflow

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo"
	"github.com/google/uuid"

	"railmark/internal/automation"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/automation/workspace"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

func (req WorkflowTarget) cloudTargetID(repo railmark.Repository, authoritativeSnap string) string {
	raw, _ := json.Marshal([]any{
		"cloud",
		req.CloudTeamID,
		req.ProjectID,
		req.RequirementID,
		req.DirectoryID,
		req.Group,
		req.Branch,
		req.Revision,
		fmt.Sprintf("%x", sha256.Sum256([]byte(authoritativeSnap))),
		repo.Directory.Path,
		repo.Identity,
	})
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func cloudMem0Space(gitScope string, cloudTeamID int64) string {
	stable := gitScope
	var parts []any
	if json.Unmarshal([]byte(gitScope), &parts) == nil && len(parts) >= 2 {
		if raw, err := json.Marshal(parts[:2]); err == nil {
			stable = string(raw)
		}
	}
	key := fmt.Sprintf("railmark-cloud-mem0:v1:%d:%s", cloudTeamID, stable)
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte(key)).String()
}

func sanitizeCloudError(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	if evidence.Sensitive(msg) {
		return i18n.New("云端执行失败（详情含疑似凭据，已隐藏）")
	}
	cleaned := evidence.ScrubHostPaths(msg)
	if cleaned != msg {
		return errors.New(cleaned)
	}
	return err
}

func sanitizeCloudSummary(summary string) string {
	if evidence.Sensitive(summary) {
		return "执行摘要含疑似凭据，已隐藏，请在独立副本中复核"
	}
	return evidence.ScrubHostPaths(summary)
}

func sanitizeCloudReport(report string) string {
	if evidence.Sensitive(report) {
		return "验证报告含疑似凭据，已隐藏，请在独立副本中复核"
	}
	return evidence.ScrubHostPaths(report)
}

func sanitizeCloudVerification(result workspace.Verification) workspace.Verification {
	// Never return raw source diffs or sensitive/local-path reports across the cloud boundary.
	result.Diff = ""
	result.Report = sanitizeCloudReport(result.Report)
	return result
}

func (a *Automation) editCloudWorkflow(ctx context.Context, req WorkflowTarget, progress *mygo.Channel[string]) (automation.RunResult, error) {
	result, err := withCloudCodeTask(ctx, a, req, "edit", func(ctx context.Context, location string, task automation.Task) (automation.RunResult, error) {
		if req.SessionID != "" {
			task.EditGate = a.cloudEditGate(req)
		}
		return automation.RunCode(ctx, req.Provider, location, task, func(s string) {
			if progress != nil {
				_ = progress.Send(evidence.SanitizeCloudText(s))
			}
		})
	})
	if err != nil {
		return automation.RunResult{}, sanitizeCloudError(err)
	}
	// Never return machine-local absolute paths or unredacted summaries across the cloud boundary.
	result.Directory = ""
	result.Summary = sanitizeCloudSummary(result.Summary)
	return result, nil
}

func (a *Automation) verifyCloudWorkflow(ctx context.Context, req WorkflowTarget, test bool) (workspace.Verification, error) {
	action := "verify"
	if !test && req.Review {
		action = "review"
	} else if !test {
		action = "recheck"
	} else if req.SelfTest {
		// Coder-only authorization. A self-test never writes a tester receipt.
		action = "edit"
	}
	result, err := withCloudCodeTask(ctx, a, req, action, func(ctx context.Context, location string, task automation.Task) (workspace.Verification, error) {
		return workspace.Verify(ctx, location, task, test)
	})
	if err != nil {
		return workspace.Verification{}, sanitizeCloudError(err)
	}
	return sanitizeCloudVerification(result), nil
}

func withCloudCodeTask[T any](
	ctx context.Context,
	a *Automation,
	req WorkflowTarget,
	action string,
	run func(context.Context, string, automation.Task) (T, error),
) (T, error) {
	var zero T
	if req.SpaceKey != "" {
		return zero, i18n.New("云端编排模式不能携带本地空间标识")
	}
	if a.desk == nil || req.GitScope == "" || req.CloudTeamID <= 0 || req.ProjectID <= 0 || req.DirectoryID <= 0 || req.RequirementID <= 0 {
		return zero, i18n.New("云端交付目标或仓库绑定参数无效")
	}
	if req.Revision <= 0 {
		return zero, i18n.New("请先在需求交接中由产品确认当前版本")
	}
	branch := strings.TrimSpace(req.Branch)
	group := strings.TrimSpace(req.Group)
	if group == "" || branch == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
		return zero, i18n.New("请核对云端交付分组与开发分支")
	}
	authReq := cloud.AuthRequest{
		GitScope: req.GitScope, CloudTeamID: req.CloudTeamID,
		RequirementID: req.RequirementID, Revision: req.Revision,
		ProjectID: req.ProjectID, Group: group, Branch: branch,
		RunID: req.RunID, StepID: req.StepID, Epoch: req.Epoch, Round: req.Round, LeaseID: req.LeaseID, LeaseToken: req.LeaseToken,
		Action: action, Snapshot: req.Snapshot,
	}
	authRes, err := a.desk.Spaces.Cloud.Authorize(ctx, authReq)
	if err != nil {
		return zero, err
	}
	sanitizedContext := ""
	if action == "edit" {
		sanitizedContext, err = evidence.SanitizeCloudContext(req.Context)
		if err != nil {
			return zero, err
		}
	}
	verified, err := a.git.VerifyCloudBinding(ctx, req.GitScope, req.ProjectID, req.DirectoryID)
	if err != nil {
		return zero, err
	}
	ctx, stopSpace := a.desk.Spaces.Watch(ctx)
	defer stopSpace()
	ctx, stopCloud, err := a.git.WatchBinding(ctx, req.GitScope, verified.Binding)
	if err != nil {
		return zero, err
	}
	defer stopCloud()

	refresh := func(c context.Context) (cloud.Grant, error) {
		c, stop := context.WithTimeout(c, 8*time.Second)
		defer stop()
		now, err := a.git.VerifyCloudBinding(c, req.GitScope, req.ProjectID, req.DirectoryID)
		if err != nil || now.Binding != verified.Binding || now.Repo.Directory.Path != verified.Repo.Directory.Path || now.Repo.Identity != verified.Repo.Identity {
			return cloud.Grant{}, desktop.ErrStaleGit
		}
		return a.desk.Spaces.Cloud.Authorize(c, authReq)
	}
	ctx, stopGrant := cloud.WatchGrant(ctx, authRes, refresh)
	defer stopGrant()
	guard := func(c context.Context) error {
		fresh, err := refresh(c)
		if err != nil || !cloud.SameGrant(authRes, fresh) {
			if err != nil {
				return err
			}
			return i18n.New("云端签署或需求内容已变更，已拒绝旧结果")
		}
		return c.Err()
	}
	if err := guard(ctx); err != nil {
		return zero, err
	}

	projectName := authRes.Authority.Delivery.ProjectName
	if projectName == "" {
		projectName = verified.Repo.ProjectName
	}
	req.Branch, req.Group = branch, group
	snap := authRes.Source
	task := automation.Task{
		Title:         snap.Title,
		Scope:         snap.Scope,
		Acceptance:    snap.Acceptance,
		Children:      snap.Children,
		Items:         append([]evidence.Item(nil), authRes.Items...),
		Project:       projectName,
		Directory:     verified.Repo.Directory.Path,
		Branch:        branch,
		Group:         group,
		RequirementID: req.RequirementID,
		Check:         guard,
		Workflow: &workspace.WorkOrder{
			AllowExisting:  req.AllowExisting,
			SignedRevision: req.Revision,
			Shared:         true,
			Implementation: snap.Implementation,
			Target:         req.cloudTargetID(verified.Repo, snap.Marshal()),
			Previous:       req.Artifact,
			Model:          req.Model,
			Thinking:       req.Thinking,
			Context:        sanitizedContext,
		},
	}
	// Isolate cloud Mem0 namespace per cloud team & stable gitScope; never query local SQLite for retired cloud IDs.
	loadCodeSettings(verified.Dir).configure(&task, mem0.Adapter{
		Team:    req.CloudTeamID,
		Space:   cloudMem0Space(req.GitScope, req.CloudTeamID),
		Profile: verified.Profile,
		Dir:     verified.Dir,
		Retired: nil,
	})

	out, err := run(ctx, filepath.Join(verified.Dir, "automation"), task)
	if err != nil {
		return zero, err
	}
	if err := guard(ctx); err != nil {
		return zero, err
	}
	return out, nil
}
