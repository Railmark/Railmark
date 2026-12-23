package gitops

import (
	"context"
	"errors"
	"os/exec"
	"strings"

	"railmark/lib/i18n"
)

func checkAttributes(ctx context.Context, path, paths string, sources []string) error {
	for _, source := range sources {
		args := []string{"check-attr", "-z", "--stdin"}
		if source != "" {
			args = append(args, source)
		}
		cmd := Command(ctx, path, append(args, "filter")...)
		cmd.Stdin = strings.NewReader(paths)
		data, err := cmd.Output()
		if err != nil {
			return external
		}
		fields := strings.Split(string(data), "\x00")
		if len(fields) != 3*strings.Count(paths, "\x00")+1 {
			return external
		}
		for i := 2; i < len(fields); i += 3 {
			if fields[i] != "unspecified" && fields[i] != "unset" {
				return external
			}
		}
	}
	return nil
}

var unsafeTree = i18n.New("无法安全核对目标树、过滤器或合并策略，请使用受信任的外部 Git 客户端")

func commitID(ctx context.Context, path, ref string) string {
	value, err := Run(ctx, path, "rev-parse", "--verify", "--end-of-options", ref+"^{commit}")
	if err != nil {
		return ""
	}
	return Line(value)
}

func worktreeHooks(ctx context.Context, path string) error {
	return CheckHooks(ctx, path, "post-checkout", "pre-merge-commit", "commit-msg", "prepare-commit-msg", "post-merge", "post-commit", "post-index-change", "reference-transaction", "post-rewrite", "pre-auto-gc")
}

// Resolve inputs without checkout. Check every path against all policy
// sources, including attributes supplied by a different side of a merge.
func incoming(ctx context.Context, path, action, ref string) (string, error) {
	if err := worktreeHooks(ctx, path); err != nil {
		return "", err
	}
	head := commitID(ctx, path, "HEAD")
	target := commitID(ctx, path, ref)
	if target == "" {
		return "", unsafeTree
	}
	trees := []string{target}
	if head != "" && head != target {
		trees = append(trees, head)
	}
	switch action {
	case "merge", "pop", "preview":
		// Native merge can launch a custom driver even during merge-tree.
		if !noCustomMerge(ctx, path) {
			return "", unsafeTree
		}
		bases, e := Run(ctx, path, "merge-base", "--all", head, target)
		if e != nil || strings.Contains(Line(bases), "\n") {
			return "", unsafeTree
		}
		base := Line(bases)
		if base != target && base != head {
			trees = append(trees, base)
			// New attribute rules synthesized by merging two versions cannot
			// be inferred by checking either side in isolation.
			if !sameAttributes(ctx, path, head, target) || !sameAttributes(ctx, path, head, base) {
				return "", unsafeTree
			}
		}
		if action == "pop" {
			out, e := Run(ctx, path, "rev-list", "--parents", "-1", target)
			fields := strings.Fields(out)
			if e != nil || len(fields) < 3 || len(fields) > 4 {
				return "", unsafeTree
			}
			trees = append(trees, fields[1:]...)
			if head != fields[1] && !sameAttributes(ctx, path, head, fields[1]) {
				return "", unsafeTree
			}
		}
	case "abort":
		if auto, err := Run(ctx, path, "rev-parse", "--verify", "--quiet", "MERGE_AUTOSTASH"); err == nil || auto != "" {
			return "", i18n.New("合并含自动储藏，请使用受信任的外部 Git 客户端处理中止")
		}
		if commitID(ctx, path, "ORIG_HEAD") != head {
			return "", i18n.New("无法确认合并的恢复来源，请使用受信任的外部 Git 客户端处理中止")
		}
	}
	current, err := Run(ctx, path, "ls-files", "--cached", "--others", "--exclude-standard", "-z")
	if err != nil {
		return "", unsafeTree
	}
	var paths strings.Builder
	paths.WriteString(current)
	sources := []string{"", "--cached"}
	seen := map[string]bool{}
	for _, tree := range trees {
		if seen[tree] {
			continue
		}
		seen[tree] = true
		names, e := Run(ctx, path, "ls-tree", "-rz", "--name-only", tree)
		if e != nil {
			return "", unsafeTree
		}
		paths.WriteString(names)
		sources = append(sources, "--source="+tree)
	}
	if err = checkAttributes(ctx, path, paths.String(), sources); err != nil {
		return "", unsafeTree
	}
	if head != commitID(ctx, path, "HEAD") || target != commitID(ctx, path, ref) {
		return "", changedIndex
	}
	return target, nil
}

func sameAttributes(ctx context.Context, path, left, right string) bool {
	_, err := Run(ctx, path, "diff-tree", "--quiet", "--no-ext-diff", "--no-textconv", "-r", left, right, "--", ":(glob)**/.gitattributes")
	return err == nil
}
func noCustomMerge(ctx context.Context, path string) bool {
	_, err := Run(ctx, path, "config", "--get-regexp", "^merge\\..*\\.driver$")
	var exit *exec.ExitError
	return errors.As(err, &exit) && exit.ExitCode() == 1
}
