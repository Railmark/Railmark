package requirement

import (
	"context"
	"database/sql"
	"errors"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

func UpdateState(ctx context.Context, db *sql.DB, id int64, state string, expectedRevision int64) (model.Workspace, error) {
	if StateLabels[state] == "" {
		return model.Workspace{}, i18n.New("请选择有效的需求状态")
	}

	return applyEdit(ctx, db, id, expectedRevision, func(tx *sql.Tx, now string) (string, error) {
		var before string
		if err := tx.QueryRowContext(ctx, "SELECT state FROM requirements WHERE id=?", id).Scan(&before); err != nil {
			return "", err
		}
		if before == state {
			return "", nil
		}
		_, err := tx.ExecContext(ctx, "UPDATE requirements SET state=?, updated_at=? WHERE id=?", state, now, id)
		return workspace.Transition("状态", StateLabels[before], StateLabels[state]), err
	})
}

func UpdateDeliveryField(ctx context.Context, db *sql.DB, id, directoryID int64, group, field, value string, expectedRevision int64) (model.Workspace, error) {
	if GroupLabels[group] == "" {
		return model.Workspace{}, i18n.New("请选择有效的项目分组")
	}
	var update string
	switch field {
	case "state":
		if DeliveryStateLabels[value] == "" {
			return model.Workspace{}, i18n.New("请选择有效的交付状态")
		}
		update = "UPDATE deliveries SET state=?"
	case "branch":
		value = model.LocalBranchName(value)
		update = "UPDATE deliveries SET branch=?"
	default:
		return model.Workspace{}, i18n.New("该交付字段不可修改")
	}

	return applyEdit(ctx, db, id, expectedRevision, func(tx *sql.Tx, now string) (string, error) {
		const key = " WHERE d.requirement_id=? AND d.directory_id=? AND d.group_name=?"
		delivery, err := workspace.ScanDelivery(tx.QueryRowContext(ctx, "SELECT "+workspace.DeliveryColumns+workspace.DeliveryFrom+key, id, directoryID, group))
		if err != nil {
			return "", err
		}
		label := delivery.ProjectName + "（" + GroupLabels[group] + "）"
		before, after := model.LocalBranchName(delivery.Branch), value
		if field == "state" {
			label += " 进度"
			before, after = DeliveryStateLabels[delivery.State], DeliveryStateLabels[value]
		} else {
			label += " 开发分支"
		}
		if before == after {
			return "", nil
		}
		if _, err := tx.ExecContext(ctx, update+" WHERE requirement_id=? AND directory_id=? AND group_name=?", value, id, directoryID, group); err != nil {
			return "", err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET revision=revision+1, updated_at=? WHERE id=?", now, id); err != nil {
			return "", err
		}
		return workspace.Transition(label, before, after), nil
	})
}

func applyEdit(ctx context.Context, db *sql.DB, id, expectedRevision int64, edit func(*sql.Tx, string) (string, error)) (model.Workspace, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	var rev int64
	var locked bool
	err = tx.QueryRowContext(ctx, "SELECT r.revision, EXISTS(SELECT 1 FROM versions v WHERE v.id=r.version_id AND v.state='released') FROM requirements r WHERE r.id=?", id).Scan(&rev, &locked)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, i18n.New("需求或关联项目已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if locked {
		return model.Workspace{}, i18n.New("已发布版本请先重新打开")
	}
	if expectedRevision <= 0 || rev != expectedRevision {
		return model.Workspace{}, i18n.New("需求修订冲突，请刷新后核对")
	}
	now := model.Stamp()
	message, err := edit(tx, now)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, i18n.New("需求或关联项目已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if message != "" {
		if err := WriteLog(ctx, tx, id, "system", message, now); err != nil {
			return model.Workspace{}, err
		}
	}
	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	return data, tx.Commit()
}
