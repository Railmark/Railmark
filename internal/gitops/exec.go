package gitops

import (
	"context"
	"errors"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"railmark/internal/model"
	"railmark/internal/platform"
	"railmark/lib/i18n"
)

var errMissingGit = i18n.Errorf("未找到 %s。请安装并将 git 加入 PATH，重启 Railmark 后重新检查", gitPlatformName)

const gitFetchTimeout = 2 * time.Minute

type ScannedDirectory struct {
	model.DirectoryPreview
	CommonDir string
}

type Locker struct {
	writes sync.Map
}

func (l *Locker) Lock(path string) (func(), error) {
	if _, busy := l.writes.LoadOrStore(path, struct{}{}); busy {
		return nil, i18n.New("此目录正在执行 Git 操作，请稍后再试")
	}
	return func() { l.writes.Delete(path) }, nil
}

func Run(ctx context.Context, path string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	output, err := Command(ctx, path, args...).Output()
	return string(output), err
}

func Command(ctx context.Context, path string, args ...string) *exec.Cmd {
	options := []string{"--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-C", path}
	binary, err := Executable()
	cmd := exec.CommandContext(ctx, binary, append(options, args...)...)
	if err != nil {
		cmd.Err = err
	}
	platform.Configure(cmd)
	for _, entry := range platform.ChildEnv() {
		name, _, _ := strings.Cut(entry, "=")
		if !strings.HasPrefix(strings.ToUpper(name), "GIT_") && !strings.EqualFold(name, "LC_ALL") {
			cmd.Env = append(cmd.Env, entry)
		}
	}
	cmd.Env = append(cmd.Env, "LC_ALL=C", "GIT_NO_LAZY_FETCH=1", "GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0")
	return cmd
}

func Line(value string) string {
	return strings.TrimSuffix(strings.TrimSuffix(value, "\n"), "\r")
}

func RemoteURL(ctx context.Context, path string) string {
	out, err := Run(ctx, path, "remote", "get-url", "origin")
	if err != nil {
		return ""
	}
	remote := SafeRemote(Line(out))
	if remote == "" || strings.Contains(remote, "://") || filepath.IsAbs(remote) || strings.Contains(remote, ":") {
		return remote
	}
	return filepath.Clean(filepath.Join(path, remote))
}

func SafeRemote(remote string) string {
	remote = strings.TrimSpace(remote)
	if strings.ContainsAny(remote, "\n\r") {
		return ""
	}
	if strings.Contains(remote, "://") {
		u, err := url.Parse(remote)
		if err != nil {
			return ""
		}
		u.User = nil
		u.RawQuery, u.Fragment, u.RawFragment, u.ForceQuery = "", "", "", false
		return u.String()
	}
	if filepath.IsAbs(remote) {
		return filepath.Clean(remote)
	}
	if pos := strings.LastIndex(remote, "@"); pos >= 0 && strings.Contains(remote[pos:], ":") {
		if remote[:pos] != "git" {
			remote = remote[pos+1:]
		}
	}
	if strings.Contains(remote, ":") {
		remote, _, _ = strings.Cut(remote, "?")
		remote, _, _ = strings.Cut(remote, "#")
	}
	return remote
}

// Canonicalize Git output, never retarget a previously registered directory.
func IsRoot(registered, reported string) bool {
	root, err := model.CanonicalDirectory(reported)
	return err == nil && registered == root
}

func directoryIssue(ctx context.Context, path string) error {
	if _, err := model.CanonicalDirectory(path); err != nil {
		return i18n.New("项目目录无法访问")
	}
	root, err := Run(ctx, path, "rev-parse", "--show-toplevel")
	if errors.Is(err, errMissingGit) {
		return err
	}
	if err != nil || !IsRoot(path, Line(root)) {
		return i18n.New("该目录没有可读取的 Git 仓库")
	}
	return nil
}

func BranchRefExists(ctx context.Context, path, ref string) bool {
	if !strings.HasPrefix(ref, "refs/heads/") && !strings.HasPrefix(ref, "refs/remotes/") {
		return false
	}
	_, err := Run(ctx, path, "show-ref", "--verify", "--quiet", "--", ref)
	return err == nil
}

// FetchedAt 读取 FETCH_HEAD 的修改时间，即这个工作区上一次 git fetch 的时间；从没拉取过时为空。
func FetchedAt(ctx context.Context, path string) string {
	out, err := Run(ctx, path, "rev-parse", "--path-format=absolute", "--git-path", "FETCH_HEAD")
	if err != nil {
		return ""
	}
	info, err := os.Stat(Line(out))
	if err != nil {
		return ""
	}
	return info.ModTime().UTC().Format(time.RFC3339)
}

func FetchOrigin(ctx context.Context, path string) string {
	probe, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	if directoryIssue(probe, path) != nil {
		return ""
	}
	if _, err := Run(probe, path, "remote", "get-url", "origin"); err != nil {
		return i18n.Text("没有名为 origin 的远端，显示的是本地记录")
	}
	ctx, cancelFetch := context.WithTimeout(ctx, gitFetchTimeout)
	defer cancelFetch()
	err := Command(ctx, path, "fetch", "--no-tags", "--no-recurse-submodules", "origin").Run()
	if err == nil {
		return ""
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return i18n.Text("拉取远端超时，显示的是本地记录")
	}
	return i18n.Text("拉取远端失败，显示的是本地记录")
}

func InspectDirectory(ctx context.Context, path string) (ScannedDirectory, error) {
	path, err := model.CanonicalDirectory(path)
	if err != nil {
		return ScannedDirectory{}, err
	}
	result := ScannedDirectory{DirectoryPreview: model.DirectoryPreview{Path: path, Name: filepath.Base(path)}}
	root, err := Run(ctx, path, "rev-parse", "--show-toplevel")
	if errors.Is(err, errMissingGit) {
		return result, err
	}
	if err != nil {
		return result, nil
	}

	rootPath, err := model.CanonicalDirectory(Line(root))
	if err != nil {
		return ScannedDirectory{}, err
	}
	result.Path = rootPath
	result.Name = filepath.Base(rootPath)
	result.Remote = RemoteURL(ctx, rootPath)
	if output, err := Run(ctx, rootPath, "rev-parse", "--path-format=absolute", "--git-common-dir"); err == nil {
		result.CommonDir = filepath.Clean(Line(output))
	}
	if output, err := Run(ctx, rootPath, "symbolic-ref", "--quiet", "--short", "HEAD"); err == nil {
		result.Branch = Line(output)
	}
	return result, nil
}

// -1 means status is unavailable. Even read-only status can invoke a clean filter.
func CountDirty(ctx context.Context, root string) int {
	if CheckFilters(ctx, root) != nil {
		return -1
	}
	out, err := Run(ctx, root, "status", "--porcelain=v1")
	if err != nil {
		return -1
	}
	if strings.TrimSpace(out) == "" {
		return 0
	}
	return len(strings.Split(strings.TrimRight(out, "\r\n"), "\n"))
}

func DetectDefaultBaseBranch(ctx context.Context, root, currentBranch string) string {
	if out, err := Run(ctx, root, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"); err == nil {
		name := strings.TrimPrefix(strings.TrimSpace(out), "origin/")
		if name != "" {
			return name
		}
	}
	for _, candidate := range []string{"main", "master", "develop"} {
		if _, err := Run(ctx, root, "show-ref", "--verify", "--quiet", "refs/heads/"+candidate); err == nil {
			return candidate
		}
	}
	return currentBranch
}
