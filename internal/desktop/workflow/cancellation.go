package workflow

import (
	"context"
	"strings"

	"railmark/lib/i18n"
)

func (a *Automation) workflowScope(mode, spaceKey, gitScope string) string {
	if mode == "cloud" {
		return gitScope
	}
	return spaceKey
}

func (a *Automation) registerJob(ctx context.Context, mode, spaceKey, gitScope, jobID string) (context.Context, func(), error) {
	if jobID == "" {
		return ctx, func() {}, ctx.Err()
	}
	if a.desk == nil {
		return ctx, func() {}, i18n.New("桌面服务未初始化")
	}
	return a.desk.Spaces.Jobs.Register(ctx, a.workflowScope(mode, spaceKey, gitScope), jobID)
}

// CancelWorkflowJob cancels all in-flight operations (draft, edit, verify, TokenSave,
// and concurrent multi-repo branches) bound to the exact (scope, jobID) pair.
func (a *Automation) CancelWorkflowJob(scope, jobID string) error {
	scope = strings.TrimSpace(scope)
	jobID = strings.TrimSpace(jobID)
	if scope == "" || jobID == "" {
		return i18n.Display(i18n.New("缺少任务取消作用域或任务标识"))
	}
	if a.desk == nil {
		return i18n.Display(i18n.New("桌面服务未初始化"))
	}
	a.desk.Spaces.Jobs.Cancel(scope, jobID)
	return nil
}
