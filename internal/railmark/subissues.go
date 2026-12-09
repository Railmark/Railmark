package railmark

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"
)

func (s *Store) QuickCreateSubIssue(ctx context.Context, parentID int64, title, priority, assignee string) (Workspace, error) {
	title = strings.TrimSpace(title)
	assignee = strings.TrimSpace(assignee)
	if priority == "" {
		priority = "none"
	}
	if title == "" {
		return Workspace{}, errors.New("请填写子任务标题")
	}
	if priorityLabels[priority] == "" {
		return Workspace{}, errors.New("请选择有效的优先级")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Workspace{}, err
	}
	defer tx.Rollback()

	var versionID, grandParent int64
	err = tx.QueryRowContext(ctx, "SELECT version_id, COALESCE(parent_id, 0) FROM requirements WHERE id=?", parentID).
		Scan(&versionID, &grandParent)
	if errors.Is(err, sql.ErrNoRows) {
		return Workspace{}, errors.New("父需求已不存在")
	}
	if err != nil {
		return Workspace{}, err
	}
	if grandParent != 0 {
		return Workspace{}, errors.New("暂不支持二级子任务嵌套")
	}

	key, err := nextIssueKey(ctx, tx)
	if err != nil {
		return Workspace{}, err
	}
	now := stamp()
	res, err := tx.ExecContext(ctx, `INSERT INTO requirements
		(version_id, issue_key, parent_id, title, state, priority, assignee, labels, updated_at)
		VALUES (?, ?, ?, ?, 'todo', ?, ?, '[]', ?)`,
		versionID, key, parentID, title, priority, assignee, now)
	if err != nil {
		return Workspace{}, err
	}
	childID, err := res.LastInsertId()
	if err != nil {
		return Workspace{}, err
	}
	if err := writeLog(ctx, tx, childID, "system", "创建子任务", now); err != nil {
		return Workspace{}, err
	}
	if err := writeLog(ctx, tx, parentID, "system", fmt.Sprintf("新增子任务 %s：%s", key, title), now); err != nil {
		return Workspace{}, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE requirements SET updated_at=? WHERE id=?", now, parentID); err != nil {
		return Workspace{}, err
	}
	data, err := readWorkspace(ctx, tx)
	if err != nil {
		return Workspace{}, err
	}
	return data, tx.Commit()
}

func (s *Store) MoveRequirementState(ctx context.Context, id int64, state string, sortOrder int64) (Workspace, error) {
	if requirementStateLabels[state] == "" {
		return Workspace{}, errors.New("请选择有效的需求状态")
	}
	return s.applyRequirementEdit(ctx, id, func(tx *sql.Tx, now string) (string, error) {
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
		return transition("状态", requirementStateLabels[before], requirementStateLabels[state]), nil
	})
}

func (s *Store) UpdateRequirementMeta(ctx context.Context, id int64, input RequirementMetaInput) (Workspace, error) {
	if input.Priority == "" {
		input.Priority = "none"
	}
	if priorityLabels[input.Priority] == "" {
		return Workspace{}, errors.New("请选择有效的优先级")
	}
	assignee := strings.TrimSpace(input.Assignee)
	labels := normalizeLabels(input.Labels)

	return s.applyRequirementEdit(ctx, id, func(tx *sql.Tx, now string) (string, error) {
		var oldPriority, oldAssignee, oldLabelsJSON string
		if err := tx.QueryRowContext(ctx, "SELECT priority, assignee, labels FROM requirements WHERE id=?", id).
			Scan(&oldPriority, &oldAssignee, &oldLabelsJSON); err != nil {
			return "", err
		}
		oldLabels := decodeLabels(oldLabelsJSON)
		var changes []string
		if oldPriority != input.Priority {
			changes = append(changes, transition("优先级", priorityLabels[oldPriority], priorityLabels[input.Priority]))
		}
		if oldAssignee != assignee {
			changes = append(changes, transition("负责人", oldAssignee, assignee))
		}
		if !slices.Equal(oldLabels, labels) {
			changes = append(changes, transition("标签", strings.Join(oldLabels, "、"), strings.Join(labels, "、")))
		}
		if len(changes) == 0 {
			return "", nil
		}
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET priority=?, assignee=?, labels=?, updated_at=? WHERE id=?",
			input.Priority, assignee, encodeLabels(labels), now, id); err != nil {
			return "", err
		}
		return strings.Join(changes, "\n"), nil
	})
}
