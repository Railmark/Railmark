package railmark

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
)

type GitWorktreeFile struct {
	Path           string `json:"path"`
	IndexStatus    string `json:"indexStatus"`
	WorktreeStatus string `json:"worktreeStatus"`
	Conflicted     bool   `json:"conflicted"`
	Untracked      bool   `json:"untracked"`
}

func ReadWorktreeFiles(ctx context.Context, d Directory) ([]GitWorktreeFile, error) {
	if issue := gitDirectoryIssue(ctx, d.Path); issue != "" {
		return nil, errors.New(issue)
	}
	out, err := git(ctx, d.Path, "status", "--porcelain=v2", "--no-renames", "--untracked-files=normal", "-z")
	if err != nil {
		return nil, errors.New("无法读取工作区改动列表")
	}
	files := []GitWorktreeFile{}
	for record := range strings.SplitSeq(out, "\x00") {
		switch {
		case strings.HasPrefix(record, "1 "):
			fields := strings.SplitN(record, " ", 9)
			if len(fields) == 9 && len(fields[1]) == 2 {
				files = append(files, GitWorktreeFile{
					Path:           fields[8],
					IndexStatus:    normalizePorcelainCode(fields[1][0]),
					WorktreeStatus: normalizePorcelainCode(fields[1][1]),
				})
			}
		case strings.HasPrefix(record, "u "):
			fields := strings.SplitN(record, " ", 11)
			if len(fields) == 11 && len(fields[1]) == 2 {
				files = append(files, GitWorktreeFile{
					Path:           fields[10],
					IndexStatus:    normalizePorcelainCode(fields[1][0]),
					WorktreeStatus: normalizePorcelainCode(fields[1][1]),
					Conflicted:     true,
				})
			}
		case strings.HasPrefix(record, "? "):
			p := strings.TrimPrefix(record, "? ")
			if p != "" {
				files = append(files, GitWorktreeFile{Path: p, Untracked: true})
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

func ReadWorktreeFilePatch(ctx context.Context, d Directory, filePath string, untracked, staged bool) (GitFilePatch, error) {
	if issue := gitDirectoryIssue(ctx, d.Path); issue != "" {
		return GitFilePatch{}, errors.New(issue)
	}
	clean := path.Clean(strings.ReplaceAll(strings.TrimSpace(filePath), "\\", "/"))
	if clean == "" || clean == "." || strings.HasPrefix(clean, "/") || clean == ".." || strings.HasPrefix(clean, "../") {
		return GitFilePatch{}, errors.New("无效的文件路径")
	}
	if untracked {
		return readUntrackedFilePatch(d.Path, clean)
	}
	args := []string{"-c", "core.quotePath=false", "diff"}
	if staged {
		args = append(args, "--cached")
	}
	args = append(args, "--unified=3", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--", exactGitPathspec(clean))
	patch, err := boundedGitOutput(ctx, d.Path, gitPatchLimit, args...)
	if errors.Is(err, errGitOutputLimit) || strings.Count(patch, "\n") > 3000 {
		return GitFilePatch{Issue: "此文件改动过大，请在本地 Git 工具中查看"}, nil
	}
	if err != nil {
		return GitFilePatch{}, errors.New("无法读取工作区文件差异")
	}
	return GitFilePatch{Patch: patch}, nil
}

func readUntrackedFilePatch(repoPath, relSlash string) (GitFilePatch, error) {
	root, err := os.OpenRoot(repoPath)
	if err != nil {
		return GitFilePatch{}, errors.New("无法打开项目目录")
	}
	defer root.Close()
	file, err := root.Open(filepath.FromSlash(relSlash))
	if err != nil {
		return GitFilePatch{}, errors.New("本地找不到该未跟踪文件")
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		return GitFilePatch{Issue: "未跟踪目录暂不支持内容预览"}, nil
	}
	data, err := io.ReadAll(io.LimitReader(file, gitPatchLimit+1))
	if err != nil {
		return GitFilePatch{}, errors.New("无法读取未跟踪文件内容")
	}
	if len(data) > gitPatchLimit {
		return GitFilePatch{Issue: "此文件过大，请在本地 Git 工具中查看"}, nil
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return GitFilePatch{Issue: "二进制未跟踪文件，暂不预览内容"}, nil
	}
	if len(data) == 0 {
		return GitFilePatch{Patch: ""}, nil
	}
	text := strings.ReplaceAll(string(data), "\r\n", "\n")
	trimmed := strings.TrimSuffix(text, "\n")
	lines := strings.Split(trimmed, "\n")
	if len(lines) > 3000 {
		return GitFilePatch{Issue: "此文件改动过大，请在本地 Git 工具中查看"}, nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "diff --git a/%s b/%s\nnew file mode 100644\n--- /dev/null\n+++ b/%s\n@@ -0,0 +1,%d @@\n",
		relSlash, relSlash, relSlash, len(lines))
	for _, line := range lines {
		b.WriteByte('+')
		b.WriteString(line)
		b.WriteByte('\n')
	}
	return GitFilePatch{Patch: b.String()}, nil
}
