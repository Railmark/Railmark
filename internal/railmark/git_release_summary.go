package railmark

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os/exec"
	"slices"
	"strings"
	"time"
)

func (s *Store) CheckMergeConflict(ctx context.Context, directoryID int64, branch, baseBranch string) (GitConflictCheck, error) {
	dir, err := s.Directory(ctx, directoryID)
	if err != nil {
		return GitConflictCheck{}, err
	}
	result := GitConflictCheck{ConflictingFiles: []string{}}
	if issue := gitDirectoryIssue(ctx, dir.Path); issue != "" {
		result.Issue = issue
		return result, nil
	}
	baseBranch = strings.TrimSpace(baseBranch)
	if baseBranch == "" {
		result.Issue = "请先配置目标合入分支"
		return result, nil
	}
	baseLabel, baseRef := resolveTargetBranch(ctx, dir.Path, baseBranch)
	if baseRef == "" {
		result.Issue = "本地和 origin 都找不到目标合入分支 " + baseBranch
		return result, nil
	}
	result.BaseRef = baseLabel

	devName := localBranchName(branch)
	devRef, devLabel := "HEAD", "当前检出"
	if devName != "" {
		devRef = "refs/heads/" + devName
		devLabel = devName
		if !gitBranchRefExists(ctx, dir.Path, devRef) {
			result.Issue = "本地找不到分支 " + devName
			return result, nil
		}
	} else if _, err := git(ctx, dir.Path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"); err != nil {
		result.Issue = "当前分支还没有提交"
		return result, nil
	}
	result.TargetRef = devLabel

	ctxOp, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	out, err := gitCommand(ctxOp, dir.Path, "merge-tree", "--write-tree", "--name-only", "--no-messages", baseRef, devRef).CombinedOutput()
	if err == nil {
		result.Clean = true
		return result, nil
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) && exitErr.ExitCode() == 1 {
		result.ConflictingFiles = parseMergeTreeConflicts(string(out))
		if len(result.ConflictingFiles) > 0 {
			return result, nil
		}
	}
	msg := string(out)
	if strings.Contains(msg, "unknown option") || strings.Contains(msg, "usage:") {
		result.Issue = "当前本机 Git 版本低于 2.38，暂不支持无污染冲突预演"
		return result, nil
	}
	result.Issue = "无法完成冲突预演，请检查本地分支状态"
	return result, nil
}

func parseMergeTreeConflicts(out string) []string {
	lines := strings.Split(strings.ReplaceAll(out, "\r\n", "\n"), "\n")
	if len(lines) <= 1 {
		return []string{}
	}
	seen := make(map[string]bool)
	var files []string
	for _, line := range lines[1:] {
		name := strings.TrimSpace(line)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		files = append(files, name)
	}
	slices.Sort(files)
	return files
}

func (s *Store) BuildRequirementSummary(ctx context.Context, requirementID int64) (GitDeliverySummary, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return GitDeliverySummary{}, err
	}
	defer tx.Rollback()

	req, err := scanRequirement(tx.QueryRowContext(ctx, requirementSelect+" WHERE id=?", requirementID))
	if errors.Is(err, sql.ErrNoRows) {
		return GitDeliverySummary{}, errors.New("需求已不存在")
	}
	if err != nil {
		return GitDeliverySummary{}, err
	}
	ver, err := scanVersion(tx.QueryRowContext(ctx, versionSelect+" WHERE id=?", req.VersionID))
	if err != nil {
		return GitDeliverySummary{}, err
	}
	req.Projects, err = readRows(ctx, tx, scanDelivery,
		"SELECT "+deliveryColumns+deliveryFrom+" WHERE d.requirement_id=? ORDER BY d.group_name DESC, p.name COLLATE NOCASE, dir.id", requirementID)
	if err != nil {
		return GitDeliverySummary{}, err
	}
	children, err := readRows(ctx, tx, scanRequirement, requirementSelect+" WHERE parent_id=? ORDER BY sort_order ASC, id ASC", requirementID)
	if err != nil {
		return GitDeliverySummary{}, err
	}
	if err := tx.Commit(); err != nil {
		return GitDeliverySummary{}, err
	}

	var b strings.Builder
	title := strings.TrimSpace(req.Key + " " + req.Title)
	fmt.Fprintf(&b, "# %s\n\n", title)
	fmt.Fprintf(&b, "- **版本**：%s\n", ver.Name)
	fmt.Fprintf(&b, "- **状态**：%s | **优先级**：%s", requirementStateLabels[req.State], priorityLabels[req.Priority])
	if req.Assignee != "" {
		fmt.Fprintf(&b, " | **负责人**：%s", req.Assignee)
	}
	b.WriteString("\n")
	if len(req.Labels) > 0 {
		fmt.Fprintf(&b, "- **标签**：%s\n", strings.Join(req.Labels, "、"))
	}
	if req.SourceURL != "" {
		fmt.Fprintf(&b, "- **需求链接**：%s\n", req.SourceURL)
	}
	if req.Scope != "" {
		fmt.Fprintf(&b, "\n## 交付范围\n%s\n", req.Scope)
	}
	if req.Acceptance != "" {
		fmt.Fprintf(&b, "\n## 验收条件\n%s\n", req.Acceptance)
	}
	if len(children) > 0 {
		b.WriteString("\n## 子任务\n")
		for _, child := range children {
			mark := " "
			if child.State == "done" {
				mark = "x"
			}
			fmt.Fprintf(&b, "- [%s] %s %s（%s）\n", mark, child.Key, child.Title, requirementStateLabels[child.State])
		}
	}
	if len(req.Projects) > 0 {
		b.WriteString("\n## 仓库变更\n")
		for _, d := range req.Projects {
			writeDeliveryMarkdown(ctx, &b, d)
		}
	}
	return GitDeliverySummary{Title: title, Markdown: strings.TrimSpace(b.String()) + "\n"}, nil
}

func writeDeliveryMarkdown(ctx context.Context, b *strings.Builder, d Delivery) {
	fmt.Fprintf(b, "\n### %s（%s）\n", d.ProjectName, groupLabels[d.Group])
	fmt.Fprintf(b, "- 分支：`%s` → 目标：`%s`\n", d.Branch, d.BaseBranch)
	if issue := gitDirectoryIssue(ctx, d.Path); issue != "" {
		fmt.Fprintf(b, "- 状态：%s\n", issue)
		return
	}
	devName := localBranchName(d.Branch)
	if devName == "" || d.BaseBranch == "" {
		b.WriteString("- 尚未完整绑定开发分支或目标分支\n")
		return
	}
	devRef := "refs/heads/" + devName
	if !gitBranchRefExists(ctx, d.Path, devRef) {
		fmt.Fprintf(b, "- 本地找不到开发分支 `%s`\n", devName)
		return
	}
	baseLabel, baseRef := resolveTargetBranch(ctx, d.Path, d.BaseBranch)
	if baseRef == "" {
		fmt.Fprintf(b, "- 找不到目标分支 `%s`\n", d.BaseBranch)
		return
	}
	if logOut, err := git(ctx, d.Path, "log", "--oneline", "-n", "30", baseRef+".."+devRef, "--"); err == nil {
		trimmed := strings.TrimSpace(logOut)
		if trimmed == "" {
			fmt.Fprintf(b, "- 相对 `%s` 暂无未合入提交\n", baseLabel)
			return
		}
		fmt.Fprintf(b, "- 相对 `%s` 的提交：\n```text\n%s\n```\n", baseLabel, trimmed)
	}
	if statOut, err := git(ctx, d.Path, "diff", "--stat", baseRef+"..."+devRef, "--"); err == nil {
		if trimmed := strings.TrimSpace(statOut); trimmed != "" {
			fmt.Fprintf(b, "- 变更统计：\n```text\n%s\n```\n", trimmed)
		}
	}
}
