package requirement

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strconv"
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

	var versionID, grandParent, squadID, workflowID int64
	err = tx.QueryRowContext(ctx, "SELECT COALESCE(version_id,0), COALESCE(parent_id, 0), squad_id, workflow_id FROM requirements WHERE id=?", parentID).
		Scan(&versionID, &grandParent, &squadID, &workflowID)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, errors.New("父需求已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if grandParent != 0 {
		return model.Workspace{}, errors.New("暂不支持二级子任务嵌套")
	}

	if v, err := targetVersion(ctx, tx, versionID); err != nil || v.State == "released" {
		return model.Workspace{}, errors.New("版本不可编辑")
	}
	key, err := nextIssueKey(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	now := model.Stamp()
	res, err := tx.ExecContext(ctx, `INSERT INTO requirements
		(version_id, issue_key, parent_id, title, state, priority, assignee, labels, squad_id, workflow_id, updated_at)
		VALUES (NULLIF(?,0), ?, ?, ?, 'todo', ?, ?, '[]', ?, ?, ?)`,
		versionID, key, parentID, title, priority, assignee, squadID, workflowID, now)
	if err != nil {
		return model.Workspace{}, err
	}
	childID, err := res.LastInsertId()
	if err != nil {
		return model.Workspace{}, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE requirements SET (direction,business_line_id)=(SELECT direction,business_line_id FROM requirements WHERE id=?) WHERE id=?", parentID, childID); err != nil {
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
		var oldSquadID, oldWorkflowID int64
		if err := tx.QueryRowContext(ctx, "SELECT priority, assignee, labels, squad_id, workflow_id FROM requirements WHERE id=?", id).
			Scan(&oldPriority, &oldAssignee, &oldLabelsJSON, &oldSquadID, &oldWorkflowID); err != nil {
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
		if oldSquadID != input.SquadID {
			changes = append(changes, workspace.Transition("归属小队", squadLabel(oldSquadID), squadLabel(input.SquadID)))
		}
		if oldWorkflowID != input.WorkflowID {
			changes = append(changes, workspace.Transition("编排流", workflowLabel(oldWorkflowID), workflowLabel(input.WorkflowID)))
		}
		if len(changes) == 0 {
			return "", nil
		}
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET priority=?, assignee=?, labels=?, squad_id=?, workflow_id=?, updated_at=? WHERE id=?",
			input.Priority, assignee, EncodeLabels(labels), input.SquadID, input.WorkflowID, now, id); err != nil {
			return "", err
		}
		return strings.Join(changes, "\n"), nil
	})
}

func squadLabel(id int64) string {
	if id <= 0 {
		return ""
	}
	return "#" + strconv.FormatInt(id, 10)
}

func workflowLabel(id int64) string {
	if id <= 0 {
		return ""
	}
	return "#" + strconv.FormatInt(id, 10)
}
