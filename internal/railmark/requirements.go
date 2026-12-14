package railmark

import (
	"context"

	"railmark/internal/store/requirement"
)

func (s *Store) SaveRequirement(ctx context.Context, input SaveRequirementInput) (int64, error) {
	return requirement.Save(ctx, s.db, input)
}

func (s *Store) UpdateRequirementState(ctx context.Context, id int64, state string) (Workspace, error) {
	return requirement.UpdateState(ctx, s.db, id, state)
}

func (s *Store) UpdateDeliveryField(ctx context.Context, id, directoryID int64, group, field, value string) (Workspace, error) {
	return requirement.UpdateDeliveryField(ctx, s.db, id, directoryID, group, field, value)
}

func (s *Store) QuickCreateSubIssue(ctx context.Context, parentID int64, title, priority, assignee string) (Workspace, error) {
	return requirement.QuickCreateSubIssue(ctx, s.db, parentID, title, priority, assignee)
}

func (s *Store) MoveRequirementState(ctx context.Context, id int64, state string, sortOrder int64) (Workspace, error) {
	return requirement.MoveState(ctx, s.db, id, state, sortOrder)
}

func (s *Store) UpdateRequirementMeta(ctx context.Context, id int64, input RequirementMetaInput) (Workspace, error) {
	return requirement.UpdateMeta(ctx, s.db, id, input)
}

func (s *Store) Logs(ctx context.Context, id int64) ([]LogEntry, error) {
	return requirement.Logs(ctx, s.db, id)
}

func (s *Store) AddNote(ctx context.Context, id int64, note string) error {
	return requirement.AddNote(ctx, s.db, id, note)
}

func (s *Store) DeleteRequirement(ctx context.Context, id int64, logCount, deliveryCount int) error {
	return requirement.Delete(ctx, s.db, id, logCount, deliveryCount)
}

func (s *Store) AutomationTarget(ctx context.Context, id, directoryID int64, group, expectedBranch string) (Requirement, Delivery, error) {
	return requirement.AutomationTarget(ctx, s.db, id, directoryID, group, expectedBranch)
}
