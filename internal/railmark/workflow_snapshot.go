package railmark

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"

	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

type DeliveryRef struct {
	DirectoryID int64
	Group       string
	Branch      string
}

type WorkflowSnapshot struct {
	CodeSnapshot
	Deliveries []Delivery
}

const maxWorkflowTargets = 6

// WorkflowSnapshot reads requirement, handoff items, transitions, and 0/1/N
// bound deliveries in a single SQLite read-only transaction.
func (s *Store) WorkflowSnapshot(ctx context.Context, team int64, key string, id int64, targets []DeliveryRef) (WorkflowSnapshot, error) {
	if len(targets) > maxWorkflowTargets {
		return WorkflowSnapshot{}, i18n.New("交付目标超过上限")
	}
	ordered, err := normalizeTargets(targets)
	if err != nil {
		return WorkflowSnapshot{}, err
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return WorkflowSnapshot{}, err
	}
	defer tx.Rollback()
	if err := verifyDesktopSpace(ctx, tx, team, key); err != nil {
		return WorkflowSnapshot{}, err
	}
	r, err := workspace.ScanRequirement(tx.QueryRowContext(ctx, workspace.RequirementSelect+" WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return WorkflowSnapshot{}, i18n.New("需求已删除")
	}
	if err != nil {
		return WorkflowSnapshot{}, err
	}
	snap, err := readSnapshotBase(ctx, tx, r, id)
	if err != nil {
		return WorkflowSnapshot{}, err
	}
	deliveries, err := readWorkflowDeliveries(ctx, tx, id, ordered)
	if err != nil {
		return WorkflowSnapshot{}, err
	}
	if len(deliveries) == 1 {
		snap.Delivery = deliveries[0]
	}
	return WorkflowSnapshot{CodeSnapshot: snap, Deliveries: deliveries}, tx.Commit()
}

func normalizeTargets(targets []DeliveryRef) ([]DeliveryRef, error) {
	if len(targets) == 0 {
		return nil, nil
	}
	ordered := append([]DeliveryRef(nil), targets...)
	slices.SortFunc(ordered, func(a, b DeliveryRef) int {
		if c := cmp.Compare(a.DirectoryID, b.DirectoryID); c != 0 {
			return c
		}
		return cmp.Compare(a.Group, b.Group)
	})
	for i, ref := range ordered {
		if ref.DirectoryID <= 0 || strings.TrimSpace(ref.Group) == "" {
			return nil, i18n.New("交付目标参数无效")
		}
		if i > 0 && ordered[i-1].DirectoryID == ref.DirectoryID && ordered[i-1].Group == ref.Group {
			return nil, i18n.New("交付目标重复")
		}
	}
	return ordered, nil
}

func readWorkflowDeliveries(ctx context.Context, tx *sql.Tx, id int64, targets []DeliveryRef) ([]Delivery, error) {
	if len(targets) == 0 {
		return nil, nil
	}
	out := make([]Delivery, 0, len(targets))
	for _, ref := range targets {
		d, err := workspace.ScanDelivery(tx.QueryRowContext(ctx, "SELECT "+workspace.DeliveryColumns+workspace.DeliveryFrom+
			" WHERE d.requirement_id=? AND d.directory_id=? AND d.group_name=?", id, ref.DirectoryID, ref.Group))
		if errors.Is(err, sql.ErrNoRows) {
			return nil, i18n.New("该项目目录已取消关联")
		}
		if err != nil {
			return nil, err
		}
		if strings.TrimSpace(d.Branch) != strings.TrimSpace(ref.Branch) {
			return nil, i18n.New("请核对关联项目的开发分支后重试")
		}
		out = append(out, d)
	}
	return out, nil
}

// CheckWorkflowDraft enforces pre-freeze vs post-freeze sign-off invariants.
// Pre-freeze (revision == 0) is strictly limited to clarifier and spec_reviewer.
func (w WorkflowSnapshot) CheckWorkflowDraft(snapshot string, revision int64, slot string) error {
	if revision < 0 {
		return i18n.New("确认版本号无效")
	}
	if revision == 0 {
		if slot != "clarifier" && slot != "spec_reviewer" {
			return i18n.New("当前节点需在人工确认需求后执行")
		}
		if w.VersionState != "open" || w.Requirement.ParentID != 0 || w.Requirement.State == "canceled" || !sameSource(w.Snapshot, snapshot) {
			return i18n.New("交付未开放或需求内容已变化，请刷新后重试")
		}
		return nil
	}
	return w.CodeSnapshot.CheckWorkflow(snapshot, revision)
}
