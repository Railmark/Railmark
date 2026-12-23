package gitops

import (
	"context"
	"errors"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"time"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

func InspectDelivery(ctx context.Context, value model.DeliveryGit, path, branch, base string) model.DeliveryGit {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if value.Issue = i18n.ErrorText(directoryIssue(ctx, path)); value.Issue != "" {
		return value
	}
	value.FetchedAt = FetchedAt(ctx, path)
	base = strings.TrimSpace(base)
	if base == "" {
		return value
	}
	head := "HEAD"
	if name := model.LocalBranchName(branch); name != "" {
		head = "refs/heads/" + name
		if !BranchRefExists(ctx, path, head) {
			value.Issue = i18n.Text("本地找不到需求绑定分支 %s", name)
			return value
		}
	} else if _, err := Run(ctx, path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"); err != nil {
		value.Issue = i18n.Text("当前分支还没有提交")
		return value
	}
	label, ref := ResolveTargetBranch(ctx, path, base)
	if ref == "" {
		value.Issue = i18n.Text("本地和 origin 都找不到目标合入分支 %s", base)
		return value
	}
	out, err := Run(ctx, path, "rev-list", "--count", ref+".."+head, "--")
	count, convErr := strconv.Atoi(Line(out))
	if err != nil || convErr != nil {
		value.Issue = i18n.Text("无法计算相对目标分支的未合并提交")
		return value
	}
	value.UnmergedCount, value.UnmergedBase = count, label
	return value
}

func CheckMergeConflict(ctx context.Context, dir model.Directory, branch, baseBranch string) model.GitConflictCheck {
	result := model.GitConflictCheck{ConflictingFiles: []string{}}
	if issue := directoryIssue(ctx, dir.Path); issue != nil {
		result.Issue = i18n.ErrorText(issue)
		return result
	}
	baseBranch = strings.TrimSpace(baseBranch)
	if baseBranch == "" {
		result.Issue = i18n.Text("请先配置目标合入分支")
		return result
	}
	baseLabel, baseRef := ResolveTargetBranch(ctx, dir.Path, baseBranch)
	if baseRef == "" {
		result.Issue = i18n.Text("本地和 origin 都找不到目标合入分支 %s", baseBranch)
		return result
	}
	result.BaseRef = baseLabel

	devName := model.LocalBranchName(branch)
	devRef, devLabel := "HEAD", i18n.Text("当前检出")
	if devName != "" {
		devRef = "refs/heads/" + devName
		devLabel = devName
		if !BranchRefExists(ctx, dir.Path, devRef) {
			result.Issue = i18n.Text("本地找不到分支 %s", devName)
			return result
		}
	} else if _, err := Run(ctx, dir.Path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"); err != nil {
		result.Issue = i18n.Text("当前分支还没有提交")
		return result
	}
	result.TargetRef = devLabel

	ctxOp, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	left, e := incoming(ctxOp, dir.Path, "preview", baseRef)
	if e != nil {
		result.Issue = i18n.ErrorText(e)
		return result
	}
	right, e := incoming(ctxOp, dir.Path, "preview", devRef)
	if e != nil {
		result.Issue = i18n.ErrorText(e)
		return result
	}
	out, err := Command(ctxOp, dir.Path, "merge-tree", "--write-tree", "--name-only", "--no-messages", left, right).CombinedOutput()
	if err == nil {
		result.Clean = true
		return result
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) && exitErr.ExitCode() == 1 {
		result.ConflictingFiles = parseMergeTreeConflicts(string(out))
		if len(result.ConflictingFiles) > 0 {
			return result
		}
	}
	msg := string(out)
	if strings.Contains(msg, "unknown option") || strings.Contains(msg, "usage:") {
		result.Issue = i18n.Text("当前本机 Git 版本低于 2.38，暂不支持无污染冲突预演")
		return result
	}
	result.Issue = i18n.Text("无法完成冲突预演，请检查本地分支状态")
	return result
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

func WriteDeliveryMarkdown(ctx context.Context, b *strings.Builder, groupLabel string, d model.Delivery) {
	i18n.Write(b, "\n### %s（%s）\n", d.ProjectName, groupLabel)
	i18n.Write(b, "- 分支：`%s` → 目标：`%s`\n", d.Branch, d.BaseBranch)
	if issue := directoryIssue(ctx, d.Path); issue != nil {
		i18n.Write(b, "- 状态：%s\n", i18n.ErrorText(issue))
		return
	}
	devName := model.LocalBranchName(d.Branch)
	if devName == "" || d.BaseBranch == "" {
		i18n.Write(b, "- 尚未完整绑定开发分支或目标分支\n")
		return
	}
	devRef := "refs/heads/" + devName
	if !BranchRefExists(ctx, d.Path, devRef) {
		i18n.Write(b, "- 本地找不到开发分支 `%s`\n", devName)
		return
	}
	baseLabel, baseRef := ResolveTargetBranch(ctx, d.Path, d.BaseBranch)
	if baseRef == "" {
		i18n.Write(b, "- 找不到目标分支 `%s`\n", d.BaseBranch)
		return
	}
	if logOut, err := Run(ctx, d.Path, "log", "--oneline", "-n", "30", baseRef+".."+devRef, "--"); err == nil {
		trimmed := strings.TrimSpace(logOut)
		if trimmed == "" {
			i18n.Write(b, "- 相对 `%s` 暂无未合入提交\n", baseLabel)
			return
		}
		i18n.Write(b, "- 相对 `%s` 的提交：\n```text\n%s\n```\n", baseLabel, trimmed)
	}
	if statOut, err := Run(ctx, d.Path, "diff", "--stat", baseRef+"..."+devRef, "--"); err == nil {
		if trimmed := strings.TrimSpace(statOut); trimmed != "" {
			i18n.Write(b, "- 变更统计：\n```text\n%s\n```\n", trimmed)
		}
	}
}
