package gitops

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"railmark/lib/i18n"
)

type IndexPlan struct {
	Tree  string
	Files []string
	Identity
}

type Identity struct{ Author, Committer string }

// Only remove Git's timestamp suffix. Git resolves config precedence and
// the effective identity with the same environment and policy as commit.
func effectiveIdent(ctx context.Context, path, variable string) string {
	out, err := Run(ctx, path, "-c", "user.useConfigOnly=true", "var", variable)
	name, _, found := strings.Cut(Line(out), "> ")
	if err != nil || !found || strings.HasSuffix(name, "<") || !utf8.ValidString(name) {
		return ""
	}
	return name + ">"
}
func commitPolicy(ctx context.Context, path string) (Identity, error) {
	if err := checkSparse(ctx, path); err != nil {
		return Identity{}, err
	}
	if err := CheckHooks(ctx, path, "pre-commit", "prepare-commit-msg", "commit-msg", "post-commit", "post-index-change", "reference-transaction", "post-rewrite"); err != nil {
		return Identity{}, err
	}
	if value, _ := Run(ctx, path, "config", "--get", "commit.gpgSign"); value != "" && Line(value) != "false" {
		return Identity{}, i18n.New("仓库要求签名，请使用已配置信任签名的外部 Git 客户端")
	}
	id := Identity{effectiveIdent(ctx, path, "GIT_AUTHOR_IDENT"), effectiveIdent(ctx, path, "GIT_COMMITTER_IDENT")}
	if id.Author == "" || id.Committer == "" {
		return Identity{}, i18n.New("请先为仓库配置有效的 Git 作者和提交者姓名、邮箱")
	}
	return id, nil
}

func PlanIndex(ctx context.Context, path string) (IndexPlan, error) {
	var p IndexPlan
	if err := CheckFilters(ctx, path); err != nil {
		return p, err
	}
	identity, err := commitPolicy(ctx, path)
	if err != nil {
		return p, err
	}
	names, err := Run(ctx, path, "diff", "--cached", "--ita-invisible-in-index", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "--ignore-submodules=none", "-z")
	if err != nil || !utf8.ValidString(names) {
		return p, changedIndex
	}
	if names == "" {
		return p, i18n.New("暂存区为空，请先暂存文件")
	}
	tree, err := Run(ctx, path, "write-tree")
	if err != nil {
		return p, changedIndex
	}
	p.Files = strings.Split(strings.TrimSuffix(names, "\x00"), "\x00")
	p.Tree, p.Identity = Line(tree), identity
	return p, nil
}

// A private index materialized by Git from the reviewed tree prevents a racing
// IDE add from slipping unrelated files into this commit. The real index stays intact.
func CommitTree(ctx context.Context, path, tree, head, message string, expected Identity, verify func() error) (string, error) {
	if strings.TrimSpace(message) == "" || strings.ContainsRune(message, 0) || !utf8.ValidString(message) {
		return "", i18n.New("请填写有效的提交说明")
	}
	if err := CheckFilters(ctx, path); err != nil {
		return "", err
	}
	if id, err := commitPolicy(ctx, path); err != nil {
		return "", err
	} else if id != expected {
		return "", changedIndex
	}
	op, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	tmp, err := os.MkdirTemp("", "railmark-index-")
	if err != nil {
		return "", i18n.New("无法创建临时索引目录")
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
	result, err := Run(ctx, path, "show", "-s", "--no-notes", "--no-show-signature", "--format=%H%x00%T%x00%P%x00%an <%ae>%x00%cn <%ce>", "HEAD")
	fields := strings.Split(Line(result), "\x00")
	if err == nil && len(fields) == 5 && fields[3] == expected.Author && fields[4] == expected.Committer && fields[1] == tree && fields[2] == head && commitErr == nil {
		return fields[0], nil
	}
	return "", i18n.New("本地提交未能确认，请先核对历史和暂存区，再决定是否重试")
}
