package gitops

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"railmark/internal/model"
)

var external = errors.New("仓库使用外部过滤器、LFS 或自定义工具，当前仅可查看历史和分支，请在已配置的受信任 Git 客户端操作")
var changedIndex = errors.New("暂存区、分支或文件已变化，请刷新后重新核对")

// Only Git interprets .gitattributes. Check before status or add can execute a clean filter.
func CheckFilters(ctx context.Context, path string) error {
	paths, e := Run(ctx, path, "ls-files", "--cached", "--others", "--exclude-standard", "-z")
	if e != nil {
		return external
	}
	sources := []string{"", "--cached"}
	// Staged removal or edits can hide the previous policy from both views.
	if _, err := Run(ctx, path, "rev-parse", "--verify", "--quiet", "HEAD"); err == nil {
		attrs, err := Run(ctx, path, "diff", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", "--no-renames", "-z", "HEAD", "--", ":(glob)**/.gitattributes")
		if err != nil {
			return external
		}
		if attrs != "" {
			sources = append(sources, "--source=HEAD")
		}
	}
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

func dirtyDigest(root *os.Root, name string) (string, error) {
	if !validGitPath(name) {
		return "", changedIndex
	}
	file, err := root.Open(filepath.FromSlash(name))
	if err != nil {
		return "", changedIndex
	}
	defer file.Close()
	stat, err := file.Stat()
	if err != nil || !stat.Mode().IsRegular() {
		return "", changedIndex
	}
	h := sha256.New()
	if _, err = io.Copy(h, file); err != nil {
		return "", changedIndex
	}
	return fmt.Sprintf("%x", h.Sum(nil)), nil
}

// Use only paths returned by the repo's own current porcelain output. One
// invocation, literal pathspecs, and NUL framing keep the selection exact.
func ChangeIndex(ctx context.Context, dir model.Directory, paths []string, undo bool, verify func() error) error {
	if len(paths) == 0 {
		return errors.New("请选择要操作的文件")
	}
	if err := CheckHooks(ctx, dir.Path, "post-index-change"); err != nil {
		return err
	}
	files, err := ReadWorktreeFiles(ctx, dir)
	if err != nil {
		return err
	}
	available := map[string]bool{}
	for _, f := range files {
		if f.Conflicted {
			return changedIndex
		}
		if undo && f.IndexStatus != "" || !undo && (f.WorktreeStatus != "" || f.Untracked) {
			available[f.Path] = true
		}
	}
	for _, name := range paths {
		if !validGitPath(name) || !available[name] || !utf8.ValidString(name) {
			return changedIndex
		}
		delete(available, name)
		info, e := os.Lstat(filepath.Join(dir.Path, filepath.FromSlash(name)))
		if e == nil && info.IsDir() {
			return errors.New("目录或子模块请在外部 Git 工具中处理")
		}
		if e != nil && !errors.Is(e, os.ErrNotExist) {
			return changedIndex
		}
	}
	args := []string{"--literal-pathspecs", "add", "--no-ignore-errors", "--all"}
	if undo {
		head, e := Run(ctx, dir.Path, "rev-parse", "--verify", "HEAD^{tree}")
		if e != nil {
			// An unborn branch has no HEAD. Let Git create its own empty tree in the repo's object format.
			if _, e = Run(ctx, dir.Path, "symbolic-ref", "--quiet", "HEAD"); e != nil {
				return changedIndex
			}
			head, e = Run(ctx, dir.Path, "mktree")
			if e != nil {
				return changedIndex
			}
		}
		args = []string{"--literal-pathspecs", "restore", "--staged", "--source=" + Line(head)}
	}
	op, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	args = append(args, "--pathspec-from-file=-", "--pathspec-file-nul")
	input := strings.Join(paths, "\x00") + "\x00"
	change := func() *exec.Cmd {
		cmd := Command(op, dir.Path, args...)
		cmd.Stdin = strings.NewReader(input)
		return cmd
	}
	baseline, err := previewPaths(op, dir.Path, paths, change())
	if err != nil {
		return err
	}
	if err = verify(); err != nil {
		return err
	}
	live, err := Run(op, dir.Path, "ls-files", "--stage", "-z")
	if err != nil || live != baseline {
		return changedIndex
	}
	if change().Run() != nil {
		return errors.New("Git 未完成暂存区操作，请检查文件、索引锁与 Git 版本并刷新")
	}
	return nil
}

// A literal pathspec can still displace an indexed ancestor or descendants.
// Let Git perform the exact operation privately, then compare the full trees.
func previewPaths(ctx context.Context, path string, selected []string, candidate *exec.Cmd) (string, error) {
	before, err := Run(ctx, path, "ls-files", "--stage", "-z")
	if err != nil {
		return "", changedIndex
	}
	tree, err := Run(ctx, path, "write-tree")
	if err != nil {
		return "", changedIndex
	}
	tmp, err := os.MkdirTemp("", "railmark-selection-")
	if err != nil {
		return "", changedIndex
	}
	defer os.RemoveAll(tmp)
	env := "GIT_INDEX_FILE=" + filepath.Join(tmp, "index")
	private := func(args ...string) *exec.Cmd {
		cmd := Command(ctx, path, args...)
		cmd.Env = append(cmd.Env, env)
		return cmd
	}
	if private("read-tree", Line(tree)).Run() != nil {
		return "", changedIndex
	}
	copyStage, err := private("ls-files", "--stage", "-z").Output()
	if err != nil || string(copyStage) != before {
		return "", changedIndex
	}
	candidate.Env = append(candidate.Env, env)
	scope := errors.New("文件与目录替换或路径冲突可能影响未选择的暂存内容，请在外部 Git 客户端核对")
	if candidate.Run() != nil {
		return "", scope
	}
	diff, err := private("diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none", "--name-only", "-z", Line(tree), "--").Output()
	if err != nil {
		return "", changedIndex
	}
	expected := make(map[string]bool, len(selected))
	for _, name := range selected {
		expected[name] = true
	}
	for name := range strings.SplitSeq(strings.TrimSuffix(string(diff), "\x00"), "\x00") {
		if !expected[name] {
			return "", scope
		}
		delete(expected, name)
	}
	if len(expected) != 0 {
		return "", scope
	}
	return before, nil
}
