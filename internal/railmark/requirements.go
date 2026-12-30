package railmark

import (
	"context"

	"railmark/internal/store/requirement"
)

func (s *Store) SaveRequirement(ctx context.Context, input SaveRequirementInput) (int64, error) {
	return requirement.Save(ctx, s.db, input)
}

func (s *Store) SaveKickoff(ctx context.Context, input SaveRequirementInput, request, plan string) (int64, error) {
	return requirement.SaveOnce(ctx, s.db, input, request, plan)
}

func (s *Store) UpdateRequirementState(ctx context.Context, id int64, state string, expectedRevision int64) (Workspace, error) {
	return requirement.UpdateState(ctx, s.db, id, state, expectedRevision)
}

func (s *Store) UpdateDeliveryField(ctx context.Context, id, directoryID int64, group, field, value string, expectedRevision int64) (Workspace, error) {
	return requirement.UpdateDeliveryField(ctx, s.db, id, directoryID, group, field, value, expectedRevision)
}

func (s *Store) QuickCreateSubIssue(ctx context.Context, parentID int64, title, priority, assignee string, assigneeActorID, parentRevision int64) (Workspace, error) {
	return requirement.QuickCreateSubIssue(ctx, s.db, parentID, title, priority, assignee, assigneeActorID, parentRevision)
}

func (s *Store) MoveRequirementState(ctx context.Context, id int64, state string, sortOrder, expectedRevision int64) (Workspace, error) {
	return requirement.MoveState(ctx, s.db, id, state, sortOrder, expectedRevision)
}

func (s *Store) Logs(ctx context.Context, id int64) ([]LogEntry, error) {
	return requirement.Logs(ctx, s.db, id)
}

func (s *Store) AddNote(ctx context.Context, id int64, note string) error {
	return requirement.AddNote(ctx, s.db, id, note)
}

func (s *Store) DeleteRequirement(ctx context.Context, id int64, logCount, deliveryCount int, expectedRevision int64) error {
	return requirement.Delete(ctx, s.db, id, logCount, deliveryCount, expectedRevision)
}

func (s *Store) AutomationTarget(ctx context.Context, id, directoryID int64, group, expectedBranch string) (Requirement, Delivery, error) {
	return requirement.AutomationTarget(ctx, s.db, id, directoryID, group, expectedBranch)
}
