package gitops

import (
	"context"
	"errors"
	"os/exec"
	"strings"

	"railmark/lib/i18n"
)

var specialIndex = i18n.New("无法精确还原意向添加或索引标记，请在受信任的 Git 客户端单独处理相关文件")

func checkSparse(ctx context.Context, path string) error {
	value, e := Run(ctx, path, "config", "--bool", "--get", "core.sparseCheckout")
	var exit *exec.ExitError
	if (e == nil && Line(value) == "false") || (errors.As(e, &exit) && exit.ExitCode() == 1) {
		return nil
	}
	return i18n.New("稀疏检出需在受信任的 Git 客户端核对暂存范围")
}

// A tree cannot express intent-to-add or per-entry flags. Restore them
// exclusively in Git's disposable index, then compare the full listing.
func restoreIndexFlags(ctx context.Context, path, tree string, private func(...string) *exec.Cmd) error {
	diff := []string{"diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "--ignore-submodules=none", "-z", "--ita-visible-in-index", tree, "--"}
	pending, err := Run(ctx, path, diff...)
	if err != nil {
		return specialIndex
	}
	if pending != "" {
		add := private("--literal-pathspecs", "add", "--intent-to-add", "--pathspec-from-file=-", "--pathspec-file-nul")
		add.Stdin = strings.NewReader(pending)
		if add.Run() != nil {
			return specialIndex
		}
	}
	flags, err := Run(ctx, path, "ls-files", "-v", "-z")
	if err != nil {
		return specialIndex
	}
	var skip, assume strings.Builder
	for record := range strings.SplitSeq(flags, "\x00") {
		if record == "" {
			continue
		}
		if len(record) < 3 || record[1] != ' ' {
			return specialIndex
		}
		switch record[0] {
		case 'S', 's':
			skip.WriteString(record[2:] + "\x00")
		case 'H', 'h':
		default:
			return specialIndex
		}
		if record[0] == 's' || record[0] == 'h' {
			assume.WriteString(record[2:] + "\x00")
		}
	}
	for option, input := range map[string]string{"--skip-worktree": skip.String(), "--assume-unchanged": assume.String()} {
		if input == "" {
			continue
		}
		cmd := private("update-index", option, "-z", "--stdin")
		cmd.Stdin = strings.NewReader(input)
		if cmd.Run() != nil {
			return specialIndex
		}
	}
	copyPending, err := private(diff...).Output()
	if err != nil || string(copyPending) != pending {
		return specialIndex
	}
	return nil
}
