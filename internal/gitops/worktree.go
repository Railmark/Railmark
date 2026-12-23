package gitops

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"unicode/utf8"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

func ReadWorktreeFiles(ctx context.Context, d model.Directory) ([]model.GitWorktreeFile, error) {
	if issue := directoryIssue(ctx, d.Path); issue != nil {
		return nil, issue
	}
	if err := CheckFilters(ctx, d.Path); err != nil {
		return nil, err
	}
	out, err := Run(ctx, d.Path, "status", "--porcelain=v2", "--no-renames", "--untracked-files=all", "-z")
	if err != nil {
		return nil, i18n.New("无法读取工作区改动列表")
	}
	if !utf8.ValidString(out) {
		return nil, i18n.New("文件名编码无效，无法准确定位文件")
	}
	files := []model.GitWorktreeFile{}
	for record := range strings.SplitSeq(out, "\x00") {
		switch {
		case strings.HasPrefix(record, "1 "):
			fields := strings.SplitN(record, " ", 9)
			if len(fields) == 9 && len(fields[1]) == 2 {
				files = append(files, model.GitWorktreeFile{
					Path:           fields[8],
					IndexStatus:    normalizePorcelainCode(fields[1][0]),
					WorktreeStatus: normalizePorcelainCode(fields[1][1]),
				})
			}
		case strings.HasPrefix(record, "u "):
			fields := strings.SplitN(record, " ", 11)
			if len(fields) == 11 && len(fields[1]) == 2 {
				files = append(files, model.GitWorktreeFile{
					Path:           fields[10],
					IndexStatus:    normalizePorcelainCode(fields[1][0]),
					WorktreeStatus: normalizePorcelainCode(fields[1][1]),
					Conflicted:     true,
				})
			}
		case strings.HasPrefix(record, "? "):
			p := strings.TrimPrefix(record, "? ")
			if p != "" {
				files = append(files, model.GitWorktreeFile{Path: p, Untracked: true})
			}
		}
	}
	return files, nil
}

func normalizePorcelainCode(b byte) string {
	if b == '.' {
		return ""
	}
	return string(b)
}

func ReadWorktreeFilePatch(ctx context.Context, d model.Directory, filePath string, untracked, staged bool) (model.GitFilePatch, error) {
	if issue := directoryIssue(ctx, d.Path); issue != nil {
		return model.GitFilePatch{}, issue
	}
	if err := CheckFilters(ctx, d.Path); err != nil {
		return model.GitFilePatch{}, err
	}
	if !validGitPath(filePath) {
		return model.GitFilePatch{}, i18n.New("无效的文件路径")
	}
	if untracked {
		// Prove it is still untracked under this exact spelling, even on a
		// case-insensitive filesystem. Never use a cleaned or trimmed alias.
		args := []string{"ls-files", "--others", "--exclude-standard", "-z", "--"}
		found, err := Run(ctx, d.Path, append(args, exactPathspec(filePath))...)
		if err != nil || found != filePath+"\x00" {
			return model.GitFilePatch{}, i18n.New("未跟踪文件已变化，请刷新文件列表")
		}
		return readUntrackedFilePatch(d.Path, filePath)
	}
	args := []string{"-c", "core.quotePath=false", "diff"}
	if staged {
		args = append(args, "--cached")
	}
	args = append(args, "--unified=3", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--")
	args = append(args, exactPathspec(filePath))
	patch, err := boundedGitOutput(ctx, d.Path, gitPatchLimit, args...)
	if errors.Is(err, errGitOutputLimit) || strings.Count(patch, "\n") > 3000 {
		return model.GitFilePatch{Issue: i18n.Text("此文件改动过大，请在本地 Git 工具中查看")}, nil
	}
	if err != nil {
		return model.GitFilePatch{}, i18n.New("无法读取工作区文件差异")
	}
	if patch == "" {
		return model.GitFilePatch{}, i18n.New("所选文件已没有对应差异，请刷新文件列表")
	}
	return model.GitFilePatch{Patch: patch}, nil
}

func validGitPath(name string) bool {
	if name == "." || !fs.ValidPath(name) || strings.ContainsRune(name, 0) {
		return false
	}
	if _, err := filepath.Localize(name); err != nil {
		return false
	}
	for part := range strings.SplitSeq(name, "/") {
		if strings.EqualFold(part, ".git") || runtime.GOOS == "windows" && strings.TrimRight(part, " .") != part {
			return false
		}
	}
	return true
}

func readUntrackedFilePatch(repoPath, relSlash string) (model.GitFilePatch, error) {
	root, err := os.OpenRoot(repoPath)
	if err != nil {
		return model.GitFilePatch{}, i18n.New("无法打开项目目录")
	}
	defer root.Close()
	current := ""
	for part := range strings.SplitSeq(relSlash, "/") {
		current = filepath.Join(current, part)
		info, err := root.Lstat(current)
		if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.IsDir() && !info.Mode().IsRegular() {
			return model.GitFilePatch{}, i18n.New("文件已变化或路径包含链接，无法安全预览")
		}
	}
	file, err := root.Open(filepath.FromSlash(relSlash))
	if err != nil {
		return model.GitFilePatch{}, i18n.New("本地找不到该未跟踪文件")
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		return model.GitFilePatch{Issue: i18n.Text("未跟踪目录暂不支持内容预览")}, nil
	}
	data, err := io.ReadAll(io.LimitReader(file, gitPatchLimit+1))
	if err != nil {
		return model.GitFilePatch{}, i18n.New("无法读取未跟踪文件内容")
	}
	if len(data) > gitPatchLimit {
		return model.GitFilePatch{Issue: i18n.Text("此文件过大，请在本地 Git 工具中查看")}, nil
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return model.GitFilePatch{Issue: i18n.Text("二进制未跟踪文件，暂不预览内容")}, nil
	}
	if len(data) == 0 {
		return model.GitFilePatch{Patch: ""}, nil
	}
	text := strings.ReplaceAll(string(data), "\r\n", "\n")
	trimmed := strings.TrimSuffix(text, "\n")
	lines := strings.Split(trimmed, "\n")
	if len(lines) > 3000 {
		return model.GitFilePatch{Issue: i18n.Text("此文件改动过大，请在本地 Git 工具中查看")}, nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "diff --git a/%s b/%s\nnew file mode 100644\n--- /dev/null\n+++ b/%s\n@@ -0,0 +1,%d @@\n",
		relSlash, relSlash, relSlash, len(lines))
	for _, line := range lines {
		b.WriteByte('+')
		b.WriteString(line)
		b.WriteByte('\n')
	}
	return model.GitFilePatch{Patch: b.String()}, nil
}
