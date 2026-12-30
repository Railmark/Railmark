package gitops

import (
	"context"
	"railmark/lib/i18n"
	"strings"
)

func MatchingSources(ctx context.Context, dir, oid, term string) ([]string, error) {
	args := []string{"grep", "--no-textconv", "-I", "-l", "-z", "-F", "-i", "-e", term, oid, "--"}
	for _, ext := range []string{"go", "ts", "tsx", "js", "jsx", "vue", "py", "java", "rs", "rb", "kt", "cs", "php", "sql", "swift", "c", "cpp", "mjs"} {
		args = append(args, "*."+ext)
	}
	rows, err := boundedGitOutput(ctx, dir, 128<<10, args...)
	if err != nil {
		return nil, i18n.New("没有足够的代码依据")
	}
	var files []string
	for raw := range strings.SplitSeq(rows, "\x00") {
		if name, ok := strings.CutPrefix(raw, oid+":"); ok && validGitPath(name) {
			files = append(files, name)
		}
	}
	return files, nil
}
