package railmark

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/store/requirement"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

func (s *Store) CheckMergeConflict(ctx context.Context, directoryID int64, branch, baseBranch string) (GitConflictCheck, error) {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return GitConflictCheck{}, err
	}
	return gitops.CheckMergeConflict(ctx, dir, branch, baseBranch), nil
}

func (s *Store) BuildRequirementSummary(ctx context.Context, requirementID int64) (GitDeliverySummary, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return GitDeliverySummary{}, err
	}
	defer tx.Rollback()

	req, err := workspace.ScanRequirement(tx.QueryRowContext(ctx, workspace.RequirementSelect+" WHERE id=?", requirementID))
	if errors.Is(err, sql.ErrNoRows) {
		return GitDeliverySummary{}, i18n.New("需求已不存在")
	}
	if err != nil {
		return GitDeliverySummary{}, err
	}
	ver, err := workspace.ScanVersion(tx.QueryRowContext(ctx, workspace.VersionSelect+" WHERE id=?", req.VersionID))
	if err != nil {
		return GitDeliverySummary{}, err
	}
	req.Projects, err = sqlite.ReadRows(ctx, tx, workspace.ScanDelivery,
		"SELECT "+workspace.DeliveryColumns+workspace.DeliveryFrom+" WHERE d.requirement_id=? ORDER BY d.group_name DESC, p.name COLLATE NOCASE, dir.id", requirementID)
	if err != nil {
		return GitDeliverySummary{}, err
	}
	children, err := sqlite.ReadRows(ctx, tx, workspace.ScanRequirement, workspace.RequirementSelect+" WHERE parent_id=? ORDER BY sort_order ASC, id ASC", requirementID)
	if err != nil {
		return GitDeliverySummary{}, err
	}
	if err := tx.Commit(); err != nil {
		return GitDeliverySummary{}, err
	}

	var b strings.Builder
	title := strings.TrimSpace(req.Key + " " + req.Title)
	fmt.Fprintf(&b, "# %s\n\n", title)
	i18n.Write(&b, "- **版本**：%s\n", ver.Name)
	i18n.Write(&b, "- **状态**：%s | **优先级**：%s", i18n.Text(requirement.StateLabels[req.State]), i18n.Text(requirement.PriorityLabels[req.Priority]))
	if req.Assignee != "" {
		i18n.Write(&b, " | **负责人**：%s", req.Assignee)
	}
	b.WriteString("\n")
	if len(req.Labels) > 0 {
		i18n.Write(&b, "- **标签**：%s\n", strings.Join(req.Labels, i18n.Text("、")))
	}
	if req.SourceURL != "" {
		i18n.Write(&b, "- **需求链接**：%s\n", req.SourceURL)
	}
	if req.Scope != "" {
		i18n.Write(&b, "\n## 交付范围\n%s\n", req.Scope)
	}
	if req.Acceptance != "" {
		i18n.Write(&b, "\n## 验收条件\n%s\n", req.Acceptance)
	}
	if len(children) > 0 {
		i18n.Write(&b, "\n## 子任务\n")
		for _, child := range children {
			mark := " "
			if child.State == "done" {
				mark = "x"
			}
			i18n.Write(&b, "- [%s] %s %s（%s）\n", mark, child.Key, child.Title, i18n.Text(requirement.StateLabels[child.State]))
		}
	}
	if len(req.Projects) > 0 {
		i18n.Write(&b, "\n## 仓库变更\n")
		for _, d := range req.Projects {
			gitops.WriteDeliveryMarkdown(ctx, &b, i18n.Text(requirement.GroupLabels[d.Group]), d)
		}
	}
	return GitDeliverySummary{Title: title, Markdown: strings.TrimSpace(b.String()) + "\n"}, nil
}
