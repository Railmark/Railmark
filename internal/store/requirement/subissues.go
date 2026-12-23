package requirement

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

func QuickCreateSubIssue(ctx context.Context, db *sql.DB, parentID int64, title, priority, assignee string, assigneeActorID, parentRevision int64) (model.Workspace, error) {
	title = strings.TrimSpace(title)
	assignee = strings.TrimSpace(assignee)
	if priority == "" {
		priority = "none"
	}
	if title == "" {
		return model.Workspace{}, i18n.New("请填写子任务标题")
	}
	if PriorityLabels[priority] == "" {
		return model.Workspace{}, i18n.New("请选择有效的优先级")
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	var versionID, grandParent, squadID, workflowID, businessLineID, rev int64
	var parentState, category, direction string
	err = tx.QueryRowContext(ctx, "SELECT COALESCE(version_id,0), COALESCE(parent_id, 0), squad_id, workflow_id, COALESCE(business_line_id,0), state, category, direction, revision FROM requirements WHERE id=?", parentID).
		Scan(&versionID, &grandParent, &squadID, &workflowID, &businessLineID, &parentState, &category, &direction, &rev)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, i18n.New("父需求已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if grandParent != 0 {
		return model.Workspace{}, i18n.New("暂不支持二级子任务嵌套")
	}
	if parentState == "canceled" {
		return model.Workspace{}, i18n.New("需求已取消，不能新建子任务")
	}
	if parentRevision <= 0 || rev != parentRevision {
		return model.Workspace{}, i18n.New("需求修订冲突，请刷新后核对")
	}
	if v, err := targetVersion(ctx, tx, versionID); err != nil || v.State == "released" {
		return model.Workspace{}, i18n.New("已发布版本请先重新打开")
	}
	if assigneeActorID > 0 {
		var name string
		if err := tx.QueryRowContext(ctx, "SELECT json_extract(body,'$.displayName') FROM local_actors WHERE id=? AND json_extract(body,'$.enabled')", assigneeActorID).Scan(&name); err != nil {
			return model.Workspace{}, i18n.New("成员不可用")
		}
		if name != "" {
			assignee = name
		}
	}
	key, err := nextIssueKey(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	now := model.Stamp()
	res, err := tx.ExecContext(ctx, `INSERT INTO requirements
		(version_id, issue_key, parent_id, title, category, direction, business_line_id, state, priority, assignee, assignee_actor_id, labels, squad_id, workflow_id, updated_at)
		VALUES (NULLIF(?,0), ?, ?, ?, ?, ?, NULLIF(?,0), 'todo', ?, ?, NULLIF(?,0), '[]', ?, ?, ?)`,
		versionID, key, parentID, title, category, direction, businessLineID, priority, assignee, assigneeActorID, squadID, workflowID, now)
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
	if _, err := tx.ExecContext(ctx, "UPDATE requirements SET revision=revision+1, updated_at=? WHERE id=?", now, parentID); err != nil {
		return model.Workspace{}, err
	}
	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	return data, tx.Commit()
}

func MoveState(ctx context.Context, db *sql.DB, id int64, state string, sortOrder, expectedRevision int64) (model.Workspace, error) {
	if StateLabels[state] == "" {
		return model.Workspace{}, i18n.New("请选择有效的需求状态")
	}
	return applyEdit(ctx, db, id, expectedRevision, func(tx *sql.Tx, now string) (string, error) {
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
