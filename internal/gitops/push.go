package gitops

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

// Paths in the Git namespace are slash-separated, including on Windows.
func PushDestination(ctx context.Context, path, source, raw, choice string) (string, error) {
	invalid := i18n.New("请选择 origin 上的单个有效分支")
	if source == "" || source == "HEAD" || strings.HasPrefix(source, "-") {
		return "", invalid
	}
	name := raw
	switch {
	case raw == "":
		name = source
	case strings.HasPrefix(raw, "refs/heads/"):
		name = strings.TrimPrefix(raw, "refs/heads/")
	case strings.HasPrefix(raw, "refs/remotes/origin/"):
		name = strings.TrimPrefix(raw, "refs/remotes/origin/")
	case strings.HasPrefix(raw, "refs/"):
		return "", invalid
	case strings.HasPrefix(raw, "origin/"):
		switch choice {
		case "tracking":
			name = strings.TrimPrefix(raw, "origin/")
		case "literal":
		default:
			return "", i18n.New("历史目标含 origin/，请明确选择实际分支名")
		}
	case strings.Contains(raw, "/"):
		remotes, err := Run(ctx, path, "remote")
		if err != nil {
			return "", invalid
		}
		for r := range strings.Lines(remotes) {
			if strings.HasPrefix(raw, Line(r)+"/") {
				return "", invalid
			}
		}
	}
	if choice != "" && !strings.HasPrefix(raw, "origin/") {
		return "", invalid
	}
	if name == "" || name == "HEAD" || strings.HasPrefix(name, "-") || strings.HasPrefix(name, "+") || strings.Contains(name, ":") {
		return "", invalid
	}
	if _, err := Run(ctx, path, "check-ref-format", "refs/heads/"+name); err != nil {
		return "", invalid
	}
	return name, nil
}

func CheckHooks(ctx context.Context, path string, names ...string) error {
	out, err := Run(ctx, path, "rev-parse", "--path-format=absolute", "--git-path", "hooks")
	if err != nil {
		return i18n.New("无法核对 Git hooks")
	}
	if Line(out) == os.DevNull {
		return nil
	}
	for _, name := range names {
		if _, e := os.Lstat(filepath.Join(Line(out), name)); !errors.Is(e, os.ErrNotExist) {
			return i18n.Errorf("检测到 %s hook，请在受信任的外部 Git 客户端执行，保留团队校验", name)
		}
	}
	return nil
}

func PushBranch(ctx context.Context, dir model.Directory, locker *Locker, branch, raw string) error {
	target, err := PushDestination(ctx, dir.Path, branch, raw, "")
	if err != nil {
		return err
	}
	return PushReviewed(ctx, dir, locker, branch, target, Inspect(ctx, dir, "", false).Head)
}

func PushReviewed(ctx context.Context, dir model.Directory, locker *Locker, branch, target, head string) error {
	unlock, err := locker.Lock(dir.Path)
	if err != nil {
		return err
	}
	defer unlock()
	if err = VerifyOrigin(ctx, dir.Path, "push", branch); err != nil {
		return err
	}
	if sign, _ := Run(ctx, dir.Path, "config", "--get", "push.gpgSign"); sign != "" && Line(sign) != "false" {
		return i18n.New("需要签名推送，请使用受信任的外部 Git 客户端")
	}
	if err = CheckHooks(ctx, dir.Path, "pre-push"); err != nil {
		return err
	}
	if _, err = PushDestination(ctx, dir.Path, branch, "refs/heads/"+target, ""); err != nil {
		return err
	}
	state := Inspect(ctx, dir, "", false)
	if state.Issue != "" || state.Branch != branch || head == "" || state.Head != head || !BranchRefExists(ctx, dir.Path, "refs/heads/"+branch) {
		return i18n.New("推送源已变化，请重新核对")
	}
	if err = CheckOperationState(ctx, dir.Path, state); err != nil {
		return err
	}
	if state.Untracked > 0 {
		return i18n.New("请先处理未跟踪文件")
	}
	run, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	// Use the exact reviewed object. Do not set upstream, follow tags, or apply user push defaults.
	err = Command(run, dir.Path, "-c", "push.autoSetupRemote=false", "-c", "push.followTags=false",
		"push", "--porcelain", "--no-recurse-submodules", "--", "origin", head+":refs/heads/"+target).Run()
	if err != nil {
		return i18n.New("推送未确认，请核对远端分支、权限和网络后再试")
	}
	return nil
}
