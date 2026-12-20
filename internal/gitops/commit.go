package gitops

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

type IndexPlan struct {
	Tree   string
	Files  []string
	Author string
}

func commitPolicy(ctx context.Context, path string) (string, error) {
	if err := CheckHooks(ctx, path, "pre-commit", "prepare-commit-msg", "commit-msg", "post-commit", "post-index-change", "reference-transaction", "post-rewrite"); err != nil {
		return "", err
	}
	if value, _ := Run(ctx, path, "config", "--get", "commit.gpgSign"); value != "" && Line(value) != "false" {
		return "", errors.New("仓库要求签名，请使用已配置信任签名的外部 Git 客户端")
	}
	name, err := Run(ctx, path, "config", "--get", "user.name")
	email, e := Run(ctx, path, "config", "--get", "user.email")
	if err != nil || e != nil || strings.TrimSpace(name) == "" || strings.TrimSpace(email) == "" {
		return "", errors.New("请先为仓库配置 Git 用户名和邮箱")
	}
	return Line(name) + " <" + Line(email) + ">", nil
}

func PlanIndex(ctx context.Context, path string) (IndexPlan, error) {
	var p IndexPlan
	if err := CheckFilters(ctx, path); err != nil {
		return p, err
	}
	author, err := commitPolicy(ctx, path)
	if err != nil {
		return p, err
	}
	names, err := Run(ctx, path, "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "--ignore-submodules=none", "-z")
	if err != nil || !utf8.ValidString(names) {
		return p, changedIndex
	}
	if names == "" {
		return p, errors.New("暂存区为空，请先暂存文件")
	}
	tree, err := Run(ctx, path, "write-tree")
	if err != nil {
		return p, changedIndex
	}
	p.Files = strings.Split(strings.TrimSuffix(names, "\x00"), "\x00")
	p.Tree, p.Author = Line(tree), author
	return p, nil
}

// A private index materialized by Git from the reviewed tree prevents a racing
// IDE add from slipping unrelated files into this commit. The real index stays intact.
func CommitTree(ctx context.Context, path, tree, head, message string, verify func() error) (string, error) {
	if strings.TrimSpace(message) == "" || strings.ContainsRune(message, 0) || !utf8.ValidString(message) {
		return "", errors.New("请填写有效的提交说明")
	}
	if err := CheckFilters(ctx, path); err != nil {
		return "", err
	}
	if _, err := commitPolicy(ctx, path); err != nil {
		return "", err
	}
	op, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	tmp, err := os.MkdirTemp("", "railmark-index-")
	if err != nil {
		return "", errors.New("无法创建临时索引目录")
	}
	defer os.RemoveAll(tmp)
	env := "GIT_INDEX_FILE=" + filepath.Join(tmp, "index")
	read := Command(op, path, "read-tree", tree)
	read.Env = append(read.Env, env)
	if read.Run() != nil {
		return "", changedIndex
	}
	current, err := Run(ctx, path, "write-tree")
	if err != nil || Line(current) != tree {
		return "", changedIndex
	}
	if err = verify(); err != nil {
		return "", err
	}
	cmd := Command(op, path, "-c", "user.useConfigOnly=true", "commit", "--file=-", "--cleanup=verbatim", "--no-status")
	cmd.Env = append(cmd.Env, env)
	cmd.Stdin = strings.NewReader(strings.TrimSpace(message) + "\n")
	commitErr := cmd.Run()
	// Read actual state even on errors. Never advise an automatic retry of a possibly completed commit.
	result, err := Run(ctx, path, "show", "-s", "--no-notes", "--no-show-signature", "--format=%H%x00%T%x00%P", "HEAD")
	fields := strings.Split(Line(result), "\x00")
	if err == nil && len(fields) == 3 && fields[1] == tree && fields[2] == head && commitErr == nil {
		return fields[0], nil
	}
	return "", errors.New("本地提交未能确认，请先核对历史和暂存区，再决定是否重试")
}
