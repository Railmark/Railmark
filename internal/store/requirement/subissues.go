package requirement

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
)

func QuickCreateSubIssue(ctx context.Context, db *sql.DB, parentID int64, title, priority, assignee string) (model.Workspace, error) {
	title = strings.TrimSpace(title)
	assignee = strings.TrimSpace(assignee)
	if priority == "" {
		priority = "none"
	}
	if title == "" {
		return model.Workspace{}, errors.New("请填写子任务标题")
	}
	if PriorityLabels[priority] == "" {
		return model.Workspace{}, errors.New("请选择有效的优先级")
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	var versionID, grandParent int64
	err = tx.QueryRowContext(ctx, "SELECT version_id, COALESCE(parent_id, 0) FROM requirements WHERE id=?", parentID).
		Scan(&versionID, &grandParent)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, errors.New("父需求已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if grandParent != 0 {
		return model.Workspace{}, errors.New("暂不支持二级子任务嵌套")
	}

	key, err := nextIssueKey(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	now := model.Stamp()
	res, err := tx.ExecContext(ctx, `INSERT INTO requirements
		(version_id, issue_key, parent_id, title, state, priority, assignee, labels, updated_at)
		VALUES (?, ?, ?, ?, 'todo', ?, ?, '[]', ?)`,
		versionID, key, parentID, title, priority, assignee, now)
	if err != nil {
		return model.Workspace{}, err
	}
	childID, err := res.LastInsertId()
	if err != nil {
		return model.Workspace{}, err
	}
	if err := WriteLog(ctx, tx, childID, "system", "创建子任务", now); err != nil {
		return model.Workspace{}, err
	}
	if err := WriteLog(ctx, tx, parentID, "system", fmt.Sprintf("新增子任务 %s：%s", key, title), now); err != nil {
		return model.Workspace{}, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE requirements SET updated_at=? WHERE id=?", now, parentID); err != nil {
		return model.Workspace{}, err
	}
	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	return data, tx.Commit()
}

func MoveState(ctx context.Context, db *sql.DB, id int64, state string, sortOrder int64) (model.Workspace, error) {
	if StateLabels[state] == "" {
		return model.Workspace{}, errors.New("请选择有效的需求状态")
	}
	return applyEdit(ctx, db, id, func(tx *sql.Tx, now string) (string, error) {
		var before string
		var oldOrder int64
		if err := tx.QueryRowContext(ctx, "SELECT state, sort_order FROM requirements WHERE id=?", id).Scan(&before, &oldOrder); err != nil {
			return "", err
		}
		if before == state && oldOrder == sortOrder {
			return "", nil
		}
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET state=?, sort_order=?, updated_at=? WHERE id=?", state, sortOrder, now, id); err != nil {
			return "", err
		}
		if before == state {
			return "", nil
		}
		return workspace.Transition("状态", StateLabels[before], StateLabels[state]), nil
	})
}

func UpdateMeta(ctx context.Context, db *sql.DB, id int64, input model.RequirementMetaInput) (model.Workspace, error) {
	if input.Priority == "" {
		input.Priority = "none"
	}
	if PriorityLabels[input.Priority] == "" {
		return model.Workspace{}, errors.New("请选择有效的优先级")
	}
	assignee := strings.TrimSpace(input.Assignee)
	labels := NormalizeLabels(input.Labels)

	return applyEdit(ctx, db, id, func(tx *sql.Tx, now string) (string, error) {
		var oldPriority, oldAssignee, oldLabelsJSON string
		if err := tx.QueryRowContext(ctx, "SELECT priority, assignee, labels FROM requirements WHERE id=?", id).
			Scan(&oldPriority, &oldAssignee, &oldLabelsJSON); err != nil {
			return "", err
		}
		oldLabels := workspace.DecodeLabels(oldLabelsJSON)
		var changes []string
		if oldPriority != input.Priority {
			changes = append(changes, workspace.Transition("优先级", PriorityLabels[oldPriority], PriorityLabels[input.Priority]))
		}
		if oldAssignee != assignee {
			changes = append(changes, workspace.Transition("负责人", oldAssignee, assignee))
		}
		if !slices.Equal(oldLabels, labels) {
			changes = append(changes, workspace.Transition("标签", strings.Join(oldLabels, "、"), strings.Join(labels, "、")))
		}
		if len(changes) == 0 {
			return "", nil
		}
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET priority=?, assignee=?, labels=?, updated_at=? WHERE id=?",
			input.Priority, assignee, EncodeLabels(labels), now, id); err != nil {
			return "", err
		}
		return strings.Join(changes, "\n"), nil
	})
}
