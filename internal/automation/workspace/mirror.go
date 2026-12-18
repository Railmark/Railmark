package workspace

import (
	"context"
	"crypto/sha256"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"

	"railmark/internal/automation/evidence"
)

type manifest map[string][32]byte

var unsafePart = regexp.MustCompile(`(?i)(^\.|secret|private|credential|api[-_]?key|access[-_]?token|config|password|\.env|(^|[-_.])keys?([-_.]|$)|^(build|dist|out|coverage|target|deps|third_party|generated|bin|obj|packages-cache|bower_components)$|[\x00-\x1f])`)

func mirrorFiles(ctx context.Context, root *os.Root, dir string) (manifest, error) {
	allowed := manifest{}
	total, visited := 0, 0
	err := fs.WalkDir(root.FS(), ".", func(name string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			return err
		}
		if name == "." {
			return nil
		}
		visited++
		if visited > 16000 || len(allowed) >= 4000 || total >= 24<<20 {
			return fs.SkipAll
		}
		if excludedPath(name) || unsafePart.MatchString(d.Name()) || len(name) > 320 {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		switch path.Ext(name) {
		case ".go", ".ts", ".tsx":
		default:
			return nil
		}
		body, err := readSource(root, name)
		if err != nil || total+len(body) > 24<<20 || evidence.Sensitive(body) {
			return nil
		}
		dest := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			return err
		}
		if err := os.WriteFile(dest, []byte(body), 0600); err != nil {
			return err
		}
		allowed[name] = sha256.Sum256([]byte(body))
		total += len(body)
		return nil
	})
	return allowed, err
}

var identifier = regexp.MustCompile(`^[a-zA-Z_$][a-zA-Z_0-9$]{0,95}$`)

type symbol struct {
	Name, File string
	Line       int
}

func verified(root *os.Root, files manifest, s symbol) (evidence.Location, bool) {
	var zero evidence.Location
	hash, ok := files[s.File]
	if !ok || !identifier.MatchString(s.Name) || s.Line < 1 {
		return zero, false
	}
	body, err := readSource(root, s.File)
	if err != nil || sha256.Sum256([]byte(body)) != hash {
		return zero, false
	}
	lines := strings.Split(body, "\n")
	if s.Line > len(lines) {
		return zero, false
	}
	line := strings.TrimSpace(lines[s.Line-1])
	name := regexp.MustCompile(`(^|[^\w$])` + regexp.QuoteMeta(s.Name) + `([^\w$]|$)`)
	if !name.MatchString(line) || len(line) > 300 || strings.HasPrefix(line, "//") || strings.HasPrefix(line, "/*") {
		return zero, false
	}
	return evidence.Location{File: s.File, Symbol: s.Name, Line: s.Line, LineText: line}, true
}

type callers struct {
	Matches []struct {
		File    string
		Line    int
		Callers []struct {
			Name, File string
			Definition int    `json:"def_line"`
			Exact      bool   `json:"resolved_exact"`
			Kind       string `json:"edge_kind"`
			References []struct {
				Line              int
				Reference, Status string
			}
		}
	}
}

// Only include an exact graph edge whose definition and call still match the clone.
func (c callers) first(root *os.Root, files manifest, target symbol) (evidence.Location, bool) {
	for _, m := range c.Matches {
		if m.File != target.File || m.Line != target.Line {
			continue
		}
		for _, caller := range m.Callers {
			if !caller.Exact || caller.Kind != "calls" {
				continue
			}
			if _, ok := verified(root, files, symbol{caller.Name, caller.File, caller.Definition}); !ok {
				continue
			}
			for _, ref := range caller.References {
				if ref.Status != "confirmed" || ref.Reference != target.Name {
					continue
				}
				v, ok := verified(root, files, symbol{target.Name, caller.File, ref.Line})
				if ok && strings.Contains(v.LineText, target.Name+"(") {
					v.Symbol = caller.Name
					v.Calls = target.Name
					return v, true
				}
			}
		}
	}
	return evidence.Location{}, false
}
