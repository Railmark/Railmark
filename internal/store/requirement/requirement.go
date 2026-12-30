package requirement

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

func Save(ctx context.Context, db *sql.DB, input model.SaveRequirementInput) (int64, error) {
	return SaveOnce(ctx, db, input, "", "")
}

func SaveOnce(ctx context.Context, db *sql.DB, input model.SaveRequirementInput, request, plan string) (int64, error) {
	if err := NormalizeRequirement(&input); err != nil {
		return 0, err
	}
	probes := make([]gitops.ScannedDirectory, len(input.Projects))
	for i, link := range input.Projects {
		if link.DirectoryID == 0 {
			probe, err := gitops.InspectDirectory(ctx, link.Path)
			if err != nil {
				return 0, i18n.Errorf("%s：%w", link.Path, err)
			}
			probes[i] = probe
		}
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	finish, prior, err := reserveKickoff(ctx, tx, input, request, plan)
	if err != nil || prior != 0 {
		return prior, err
	}

	var parentCanceled bool
	if input.ParentID != 0 {
		var pVersion, grandParent int64
		err := tx.QueryRowContext(ctx, "SELECT COALESCE(version_id,0), COALESCE(parent_id, 0),direction,coalesce(business_line_id,0),state='canceled' FROM requirements WHERE id=?", input.ParentID).Scan(&pVersion, &grandParent, &input.Direction, &input.BusinessLineID, &parentCanceled)
		if errors.Is(err, sql.ErrNoRows) {
			return 0, i18n.New("父需求已不存在")
		}
		if err != nil {
			return 0, err
		}
		if grandParent != 0 {
			return 0, i18n.New("暂不支持二级子任务嵌套")
		}
		input.VersionID = pVersion
	}

	target, err := targetVersion(ctx, tx, input.VersionID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, i18n.New("请选择有效的版本")
	}
	if err != nil {
		return 0, err
	}

	if target.State == "released" {
		return 0, i18n.New("已发布版本请先重新打开")
	}
	var previous model.Requirement
	if input.ID != 0 {
		previous, err = workspace.ScanRequirement(tx.QueryRowContext(ctx, workspace.RequirementSelect+" WHERE id=?", input.ID))
		if errors.Is(err, sql.ErrNoRows) {
			return 0, i18n.New("需求已不存在")
		}
		if err != nil {
			return 0, err
		}
		previous.Projects, err = sqlite.ReadRows(ctx, tx, workspace.ScanDelivery, "SELECT "+workspace.DeliveryColumns+workspace.DeliveryFrom+" WHERE d.requirement_id=?", input.ID)
		if err != nil {
			return 0, err
		}
		if previous.ParentID != input.ParentID {
			return 0, i18n.New("不能更换父需求")
		}
		if old, err := targetVersion(ctx, tx, previous.VersionID); err != nil || old.State == "released" {
			return 0, i18n.New("原版本不可编辑")
		}
	}

	if input.BodyDocument == "" {
		input.BodyDocument = previous.BodyDocument
	}
	if (previous.State == "canceled" || parentCanceled) && (input.ID == 0 || input.Background != previous.Background ||
		input.Implementation != previous.Implementation || input.Scope != previous.Scope || input.Acceptance != previous.Acceptance ||
		input.BodyDocument != previous.BodyDocument) {
		return 0, i18n.New("需求已取消")
	}
	if err := preparePlanning(ctx, tx, &input, previous); err != nil {
		return 0, err
	}
	now := model.Stamp()
	id, err := writeRequirement(ctx, tx, input, now)
	if err != nil {
		return 0, err
	}
	if input.ID != 0 && previous.ParentID == 0 && (previous.VersionID != input.VersionID || previous.Direction != input.Direction) {
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET version_id=NULLIF(?,0),direction=?,business_line_id=(SELECT business_line_id FROM requirements WHERE id=?) WHERE parent_id=?", input.VersionID, input.Direction, id, id); err != nil {
			return 0, err
		}
	}
	deliveries, deliveriesChanged, err := saveDeliveries(ctx, tx, id, input.Projects, probes, previous.Projects)
	if err != nil {
		return 0, err
	}
	if input.ID != 0 && deliveriesChanged {
		if _, err := tx.ExecContext(ctx, "UPDATE requirements SET revision=revision+1 WHERE id=? AND revision=?", id, previous.Revision); err != nil {
			return 0, err
		}
	}
	message := "创建需求"
	if previous.ID != 0 {
		oldVersion, err := targetVersion(ctx, tx, previous.VersionID)
		if err != nil {
			return 0, err
		}
		message = summarizeChanges(previous, input, deliveries, oldVersion.Name, target.Name)
	}
	if message != "" {
		if err := WriteLog(ctx, tx, id, "system", message, now); err != nil {
			return 0, err
		}
	}
	if finish != nil {
		if err = finish(id); err != nil {
			return 0, err
		}
	}
	return id, tx.Commit()
}

func nextIssueKey(ctx context.Context, tx *sql.Tx) (string, error) {
	if _, err := tx.ExecContext(ctx, `INSERT INTO preferences (key, value) VALUES ('issue_seq', 1)
		ON CONFLICT(key) DO UPDATE SET value = value + 1`); err != nil {
		return "", err
	}
	var seq int64
	if err := tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key='issue_seq'").Scan(&seq); err != nil {
		return "", err
	}
	return fmt.Sprintf("RM-%d", seq), nil
}

func writeRequirement(ctx context.Context, tx *sql.Tx, input model.SaveRequirementInput, now string) (int64, error) {
	labelsJSON := EncodeLabels(input.Labels)
	if input.ID == 0 {
		key, err := nextIssueKey(ctx, tx)
		if err != nil {
			return 0, err
		}
		var parent any
		if input.ParentID != 0 {
			parent = input.ParentID
		}
		res, err := tx.ExecContext(ctx, `INSERT INTO requirements
            (version_id,issue_key,parent_id,title,category,direction,business_line_id,state,priority,assignee,assignee_actor_id,engineer_id,product_actor_id,planned_date,planned_start_time,planned_end_time,labels,squad_id,workflow_id,background,implementation,scope,acceptance,body_document,source_url,updated_at)
            VALUES (NULLIF(?,0),?,?,?,?,?,NULLIF(?,0),?,?,?,NULLIF(?,0),NULLIF(?,0),NULLIF(?,0),NULLIF(?,''),NULLIF(?,''),NULLIF(?,''),?,?,?,?,?,?,?,?,?,?)`,
			input.VersionID, key, parent, input.Title, input.Category, input.Direction, input.BusinessLineID, input.State,
			input.Priority, input.Assignee, input.AssigneeActorID, input.EngineerID, input.ProductActorID, input.PlannedDate, input.PlannedStartTime, input.PlannedEndTime,
			labelsJSON, input.SquadID, input.WorkflowID, input.Background, input.Implementation,
			input.Scope, input.Acceptance, input.BodyDocument, input.SourceURL, now)
		if err != nil {
			return 0, err
		}
		return res.LastInsertId()
	}
	_, err := tx.ExecContext(ctx, `UPDATE requirements SET version_id=NULLIF(?,0), title=?, category=?, direction=?, business_line_id=NULLIF(?,0), state=?,
        priority=?, assignee=?, assignee_actor_id=NULLIF(?,0), engineer_id=NULLIF(?,0), product_actor_id=NULLIF(?,0), planned_date=NULLIF(?,''), planned_start_time=NULLIF(?,''), planned_end_time=NULLIF(?,''), labels=?, squad_id=?, workflow_id=?, background=?, implementation=?, scope=?, acceptance=?, body_document=?, source_url=?, updated_at=? WHERE id=?`,
		input.VersionID, input.Title, input.Category, input.Direction, input.BusinessLineID, input.State,
		input.Priority, input.Assignee, input.AssigneeActorID, input.EngineerID, input.ProductActorID, input.PlannedDate, input.PlannedStartTime, input.PlannedEndTime,
		labelsJSON, input.SquadID, input.WorkflowID, input.Background, input.Implementation,
		input.Scope, input.Acceptance, input.BodyDocument, input.SourceURL, now, input.ID)
	return input.ID, err
}

// AutomationTarget resolves the selected delivery from saved workspace data.
func AutomationTarget(ctx context.Context, db *sql.DB, id, directoryID int64, group, expectedBranch string) (model.Requirement, model.Delivery, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return model.Requirement{}, model.Delivery{}, err
	}
	defer tx.Rollback()
	return ReadAutomationTarget(ctx, tx, id, directoryID, group, expectedBranch)
}

func ReadAutomationTarget(ctx context.Context, tx *sql.Tx, id, directoryID int64, group, expectedBranch string) (model.Requirement, model.Delivery, error) {
	req, err := workspace.ScanRequirement(tx.QueryRowContext(ctx, workspace.RequirementSelect+" WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return model.Requirement{}, model.Delivery{}, i18n.New("需求已删除")
	}
	if err != nil {
		return model.Requirement{}, model.Delivery{}, err
	}
	delivery, err := workspace.ScanDelivery(tx.QueryRowContext(ctx, "SELECT "+workspace.DeliveryColumns+workspace.DeliveryFrom+
		" WHERE d.requirement_id=? AND d.directory_id=? AND d.group_name=?", id, directoryID, group))
	if errors.Is(err, sql.ErrNoRows) {
		return model.Requirement{}, model.Delivery{}, i18n.New("该项目目录已取消关联")
	}
	if err != nil {
		return model.Requirement{}, model.Delivery{}, err
	}
	if strings.TrimSpace(delivery.Branch) == "" || delivery.Branch != expectedBranch {
		return model.Requirement{}, model.Delivery{}, i18n.New("请核对关联项目的开发分支后重试")
	}
	return req, delivery, nil
}

func targetVersion(ctx context.Context, tx *sql.Tx, id int64) (model.Version, error) {
	if id == 0 {
		return model.Version{Name: "待排期", State: "open"}, nil
	}
	return workspace.ScanVersion(tx.QueryRowContext(ctx, workspace.VersionSelect+" WHERE id=?", id))
}
