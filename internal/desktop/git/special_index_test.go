package git

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestRound3SpecialIndex(t *testing.T) {
	for _, kind := range []string{"intent", "unborn", "linked", "flags", "sparse"} {
		t.Run(kind, func(t *testing.T) {
			f := newLab(t, kind != "unborn")
			if kind == "linked" {
				other := filepath.Join(t.TempDir(), "linked")
				f.git("worktree", "add", "-b", "linked", other)
				var e error
				f.dir, e = f.d.Spaces.Current().ImportProject(t.Context(), other, 0, "linked")
				mustLab(t, e)
			}
			if kind == "flags" || kind == "sparse" {
				for _, name := range []string{"assume", "skip"} {
					f.write(name, "base")
				}
				f.git("add", ".")
				f.git("commit", "-m", "base")
				if kind == "flags" {
					f.git("update-index", "--assume-unchanged", "assume")
					f.git("update-index", "--skip-worktree", "skip")
					f.write("assume", "hidden")
					f.write("skip", "hidden")
				} else {
					f.git("sparse-checkout", "init", "--cone", "--sparse-index")
				}
			}
			f.write("draft", "ide edit")
			f.git("add", "-N", "draft")
			f.write("wanted", "mine")
			before := f.git("ls-files", "-v", "--stage", "-z")
			if kind == "sparse" {
				check := f.unchanged("draft", "wanted")
				e := f.g.StagePaths(t.Context(), f.review().Token, []string{"wanted"}, false)
				check(e)
				if !strings.Contains(e.Error(), "稀疏") {
					t.Fatal("missing sparse handoff", e)
				}
				return
			}
			f.stage(false, "wanted")
			got := f.git("status", "--porcelain")
			if !strings.Contains(got, " A draft") || !strings.Contains(got, "A  wanted") {
				t.Fatal(got)
			}
			if f.git("diff", "--cached", "--name-only") != "wanted" {
				t.Fatal("draft staged")
			}
			f.stage(true, "wanted")
			if f.git("ls-files", "-v", "--stage", "-z") != before {
				t.Fatal("lost index flags or object")
			}
			f.stage(false, "wanted")
			p := f.plan()
			if !slices.Equal(p.Files, []string{"wanted"}) {
				t.Fatal("incorrect preview", p.Files)
			}
			oid := f.commit(p, "only wanted")
			if f.git("ls-tree", "--name-only", oid, "draft") != "" || f.git("show", oid+":wanted") != "mine" {
				t.Fatal("incorrect tree")
			}
			after := f.git("ls-files", "-v", "--stage", "-z")
			t.Logf("before=%q staged=%q after=%q commit=%s", before, got, after, oid)
			if !strings.HasPrefix(after, before) || f.git("status", "--porcelain") != " A draft" {
				t.Fatal("intent or flags lost")
			}
			for _, file := range []string{"draft", "assume", "skip"} {
				if kind != "flags" && file != "draft" {
					continue
				}
				data, e := os.ReadFile(filepath.Join(f.dir.Path, file))
				mustLab(t, e)
				if (file == "draft" && string(data) != "ide edit") || (file != "draft" && string(data) != "hidden") {
					t.Fatal("worktree changed")
				}
			}
			f.stage(false, "draft")
			if f.git("diff", "--cached", "--name-only") != "draft" {
				t.Fatal("explicit draft selection failed")
			}
		})
	}
}
