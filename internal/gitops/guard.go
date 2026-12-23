package gitops

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"railmark/lib/i18n"
)

// Fingerprint mutable inputs privately. In particular, never serialize raw config
// (credential helpers, push URLs, includes) into the WebView or an error.
func ReviewHash(ctx context.Context, path string) (string, error) {
	if err := CheckFilters(ctx, path); err != nil {
		return "", err
	}
	root, err := os.OpenRoot(path)
	if err != nil {
		return "", changedIndex
	}
	defer root.Close()
	h := sha256.New()
	for _, args := range [][]string{
		{"config", "--null", "--list"},
		{"for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", "refs/heads", "refs/remotes", "refs/stash"},
		{"ls-files", "--stage", "-v", "-z"},
		{"status", "--branch", "--porcelain=v2", "-z", "--untracked-files=all"},
		{"stash", "list", "--format=%H"},
	} {
		raw, err := Run(ctx, path, args...)
		if err != nil {
			return "", i18n.New("无法核对仓库配置、引用或改动，请刷新")
		}
		fmt.Fprintf(h, "%d:%s", len(raw), raw)
	}
	// Porcelain alone does not distinguish two edits to the same conflicted file.
	op := detectInProgressOp(ctx, path)
	fmt.Fprint(h, op)
	if op == "merge" {
		for _, ref := range []string{"MERGE_HEAD", "ORIG_HEAD", "MERGE_AUTOSTASH"} {
			fmt.Fprintln(h, ref, commitID(ctx, path, ref))
		}
	}
	changed, err := Run(ctx, path, "ls-files", "--modified", "--others", "--exclude-standard", "-z")
	if err != nil {
		return "", i18n.New("未能核对工作区文件")
	}
	for file := range strings.SplitSeq(changed, "\x00") {
		if file == "" {
			continue
		}
		info, err := os.Lstat(filepath.Join(path, file))
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
			fmt.Fprintln(h, "removed", file)
			continue
		}
		if err != nil {
			return "", i18n.New("工作区文件已变化，请刷新")
		}
		if info.Mode().IsRegular() {
			digest, err := dirtyDigest(root, file)
			if err != nil {
				return "", err
			}
			fmt.Fprintln(h, digest)
		} else if info.Mode()&os.ModeSymlink != 0 {
			to, e := root.Readlink(filepath.FromSlash(file))
			if e != nil {
				return "", changedIndex
			}
			fmt.Fprintln(h, to)
		}
		fmt.Fprintln(h, file, info.Mode(), info.Size(), info.ModTime().UnixNano())
	}
	return fmt.Sprintf("%x", h.Sum(nil)), nil
}

func VerifyOrigin(ctx context.Context, path, action, branch string) error {
	if action != "pull" && action != "push" && action != "fetch" {
		return nil
	}
	if action != "fetch" {
		out, err := Run(ctx, path, "config", "--get", "branch."+branch+".remote")
		if err == nil && Line(out) != "origin" {
			return i18n.New("当前上游不是已核对的 origin，请在本机确认远程配置")
		}
	}
	remote, err := Run(ctx, path, "remote", "get-url", "--all", "origin")
	if err != nil || strings.Contains(Line(remote), "\n") {
		return i18n.New("请先核对唯一的 origin 地址")
	}
	if action == "push" {
		push, err := Run(ctx, path, "remote", "get-url", "--push", "--all", "origin")
		if err != nil || push != remote {
			return i18n.New("推送地址与已核对的 origin 不同，请检查推送配置")
		}
		if value, _ := Run(ctx, path, "config", "--bool", "--get", "remote.origin.mirror"); Line(value) == "true" {
			return i18n.New("不支持镜像推送")
		}
	}
	return nil
}
