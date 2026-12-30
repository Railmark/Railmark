package workspace

import (
	"context"
	"railmark/internal/automation/evidence"
	"railmark/internal/gitops"
	"railmark/lib/i18n"
	"strings"
	"unicode/utf8"
)

type KickoffProof struct {
	Commit string   `json:"commit"`
	Files  []string `json:"files"`
}

// Search immutable tracked blobs, never the live working tree. Do not return snippets.
func KickoffLookup(ctx context.Context, dir, branch, term, expected string) (KickoffProof, error) {
	var result KickoffProof
	term = strings.TrimSpace(term)
	if len(term) < 2 || len(term) > 96 || strings.ContainsAny(term, "\r\n\x00") || evidence.Sensitive(term) {
		return result, i18n.New("请提供可查证的关键词")
	}
	targets := []RepoTarget{{Directory: dir, Branch: branch}}
	bases, err := ProbeBranches(ctx, targets)
	oid := bases[targetKey(targets[0])]
	if err != nil || oid == "" || expected != "" && expected != oid {
		return result, i18n.New("开发分支已变化，请重试")
	}
	names, err := gitops.MatchingSources(ctx, dir, oid, term)
	if err != nil {
		return result, err
	}
	for _, name := range names {
		if excludedPath(name) || !utf8.ValidString(name) || evidence.Sensitive(name) {
			continue
		}
		result.Files = append(result.Files, name)
		if len(result.Files) == 5 {
			break
		}
	}
	if len(result.Files) == 0 {
		return result, i18n.New("没有足够的代码依据")
	}
	result.Commit = oid
	return result, CheckBranches(ctx, targets, bases)
}
