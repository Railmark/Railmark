package requirement

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

type deliveryKey struct {
	directoryID int64
	group       string
}

func saveDeliveries(ctx context.Context, tx *sql.Tx, id int64, links []model.ProjectLink, probes []gitops.ScannedDirectory, previous []model.Delivery) ([]model.Delivery, bool, error) {
	if len(links) == len(previous) && slices.EqualFunc(links, previous, func(a model.ProjectLink, b model.Delivery) bool {
		return a.DirectoryID > 0 && a.DirectoryID == b.DirectoryID && a.Group == b.Group && a.State == b.State && a.Branch == b.Branch && a.BaseBranch == b.BaseBranch && a.PushTarget == b.PushTarget
	}) {
		return previous, false, nil
	}
	known := make(map[int64]bool)
	for _, d := range previous {
		known[d.DirectoryID] = true
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM deliveries WHERE requirement_id=?", id); err != nil {
		return nil, false, err
	}

	deliveries := make([]model.Delivery, 0, len(links))
	seen := make(map[deliveryKey]bool)
	for i, link := range links {
		dir, err := resolveDirectory(ctx, tx, link, probes[i], known)
		if err != nil {
			return nil, false, err
		}
		key := deliveryKey{dir.ID, link.Group}
		if seen[key] {
			return nil, false, i18n.New("同一组中重复关联了同一个项目目录")
		}
		seen[key] = true
		_, err = tx.ExecContext(ctx, `INSERT INTO deliveries
            (requirement_id,directory_id,group_name,state,branch,base_branch,push_target) VALUES (?,?,?,?,?,?,?)`,
			id, dir.ID, link.Group, link.State, link.Branch, link.BaseBranch, link.PushTarget)
		if err != nil {
			return nil, false, err
		}
		d, err := workspace.ScanDelivery(tx.QueryRowContext(ctx, "SELECT "+workspace.DeliveryColumns+workspace.DeliveryFrom+
			" WHERE d.requirement_id=? AND d.directory_id=? AND d.group_name=?", id, dir.ID, link.Group))
		if err != nil {
			return nil, false, err
		}
		deliveries = append(deliveries, d)
	}
	return deliveries, true, nil
}

func resolveDirectory(ctx context.Context, tx *sql.Tx, link model.ProjectLink, probe gitops.ScannedDirectory, known map[int64]bool) (model.Directory, error) {
	if link.DirectoryID == 0 {
		return workspace.SaveDirectory(ctx, tx, probe, link.ProjectID, link.ProjectName)
	}
	dir, err := workspace.ScanDirectory(tx.QueryRowContext(ctx, workspace.DirectorySelect+" WHERE id=?", link.DirectoryID))
	if errors.Is(err, sql.ErrNoRows) {
		return model.Directory{}, i18n.New("所选项目目录已不存在")
	}
	if err != nil {
		return model.Directory{}, err
	}
	if !known[dir.ID] {
		if _, err := model.CanonicalDirectory(dir.Path); err != nil {
			return model.Directory{}, i18n.Errorf("%s：%w", dir.Path, err)
		}
	}
	return dir, err
}

func summarizeChanges(old model.Requirement, input model.SaveRequirementInput, deliveries []model.Delivery, oldVersion, newVersion string) string {
	changes := []string{}
	if old.Title != input.Title {
		changes = append(changes, workspace.Transition("标题", old.Title, input.Title))
	}
	if old.Category != input.Category {
		changes = append(changes, workspace.Transition("需求类型", CategoryLabels[old.Category], CategoryLabels[input.Category]))
	}
	if old.Direction != input.Direction {
		changes = append(changes, workspace.Transition("方向", old.Direction, input.Direction))
	}
	if old.VersionID != input.VersionID {
		changes = append(changes, workspace.Transition("版本", oldVersion, newVersion))
	}
	if old.State != input.State {
		changes = append(changes, workspace.Transition("状态", StateLabels[old.State], StateLabels[input.State]))
	}
	if old.Priority != input.Priority {
		changes = append(changes, workspace.Transition("优先级", PriorityLabels[old.Priority], PriorityLabels[input.Priority]))
	}
	if old.Assignee != input.Assignee {
		changes = append(changes, workspace.Transition("负责人", old.Assignee, input.Assignee))
	}
	if !slices.Equal(old.Labels, input.Labels) {
		changes = append(changes, workspace.Transition("标签", strings.Join(old.Labels, "、"), strings.Join(input.Labels, "、")))
	}
	for _, field := range []struct{ label, before, after string }{
		{"需求背景", old.Background, input.Background},
		{"实现逻辑", old.Implementation, input.Implementation},
		{"交付范围", old.Scope, input.Scope},
		{"验收条件", old.Acceptance, input.Acceptance},
		{"原始链接", old.SourceURL, input.SourceURL},
	} {
		if field.before != field.after {
			changes = append(changes, "更新"+field.label)
		}
	}

	if old.BodyDocument != input.BodyDocument && old.Background == input.Background && old.Implementation == input.Implementation &&
		old.Scope == input.Scope && old.Acceptance == input.Acceptance {
		changes = append(changes, "更新需求内容")
	}

	previous := make(map[deliveryKey]model.Delivery)
	for _, d := range old.Projects {
		previous[deliveryKey{d.DirectoryID, d.Group}] = d
	}
	current := make(map[deliveryKey]bool)
	for _, d := range deliveries {
		key := deliveryKey{d.DirectoryID, d.Group}
		current[key] = true
		before, ok := previous[key]
		title := d.ProjectName + "（" + GroupLabels[d.Group] + "）"
		if !ok {
			changes = append(changes, "关联项目 "+title+" · "+d.Path)
			if d.Branch != "" {
				changes = append(changes, workspace.Transition(title+" 开发分支", "", d.Branch))
			}
			continue
		}
		for _, field := range []struct{ label, before, after string }{
			{"进度", DeliveryStateLabels[before.State], DeliveryStateLabels[d.State]},
			{"开发分支", model.LocalBranchName(before.Branch), d.Branch},
			{"目标合入分支", before.BaseBranch, d.BaseBranch},
			{"预期推送目标", before.PushTarget, d.PushTarget},
		} {
			if field.before != field.after {
				changes = append(changes, workspace.Transition(title+" "+field.label, field.before, field.after))
			}
		}
	}
	for _, d := range old.Projects {
		if !current[deliveryKey{d.DirectoryID, d.Group}] {
			changes = append(changes, "移除项目 "+d.ProjectName+"（"+GroupLabels[d.Group]+"） · "+d.Path)
		}
	}
	return strings.Join(changes, "\n")
}
