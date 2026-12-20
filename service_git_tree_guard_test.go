package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"railmark/internal/gitops"
	"strings"
	"testing"
)

func TestRound3IncomingTree(t *testing.T) {
	for _, action := range []string{"checkout", "checkout-remote", "create-at", "create-switch", "merge", "pull", "pop", "abort", "mixed", "moved"} {
		t.Run(action, func(t *testing.T) {
			f := newLab(t, true)
			f.write("stable", "unchanged")
			if action == "mixed" {
				f.write("local.bin", "local")
			}
			f.git("add", ".")
			f.git("commit", "-m", "base")
			f.git("push", "-u", "origin", "main")
			f.git("switch", "-c", "assets")
			f.write(".gitattributes", "*.bin filter=example\n")
			if action != "mixed" {
				f.write("example.bin", "original")
			}
			f.git("add", ".")
			if action == "pop" {
				f.write("extra", "untracked")
				f.git("stash", "push", "-u")
			} else {
				f.git("commit", "-m", "target")
			}
			f.git("switch", "main")
			ref := "refs/heads/assets"
			op := GitChange{Kind: action, Ref: ref, Name: "created"}
			base := "assets"
			switch action {
			case "pull":
				f.git("--git-dir="+f.bare, "fetch", f.dir.Path, "refs/heads/assets:refs/heads/main")
			case "checkout-remote":
				f.git("push", "origin", "assets:refs/heads/from-origin")
				op.Ref = "refs/remotes/origin/from-origin"
			case "pop":
				op.Ref = "stash@{0}"
			case "mixed":
				op.Kind = "merge"
			case "moved":
				f.git("branch", "future")
				op.Kind = "checkout"
				op.Ref = "refs/heads/future"
			case "abort":
				// A real conflicted merge with an attribute-bearing autostash.
				f.git("switch", "-c", "conflict")
				f.write("stable", "right")
				f.git("commit", "-am", "right")
				f.git("switch", "main")
				f.write("stable", "left")
				f.git("commit", "-am", "left")
				if exec.Command("git", "-C", f.dir.Path, "merge", "conflict").Run() == nil {
					t.Fatal("missing conflict")
				}
				f.git("update-ref", "MERGE_AUTOSTASH", f.git("rev-parse", "assets"))
				op.Ref = "merge"
			}
			f.git("config", "filter.example.smudge", "echo ran > invoked; tr a-z A-Z")
			v, err := f.g.ReviewGit(t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, base)
			mustLab(t, err)
			if action == "moved" {
				f.git("branch", "-f", "future", "assets")
			}
			check := f.unchanged("stable")
			branch := f.git("branch", "--show-current")
			status := f.git("status", "--porcelain", "-uall")
			stash := f.git("stash", "list")
			_, err = f.g.ApplyGit(t.Context(), v.Token, op)
			check(err)
			if action != "moved" && !strings.Contains(err.Error(), "Git 客户端") {
				t.Fatal("missing external handoff", err)
			}
			for _, name := range []string{"invoked", "example.bin", ".gitattributes", "extra"} {
				if _, e := os.Stat(filepath.Join(f.dir.Path, name)); !os.IsNotExist(e) {
					t.Fatalf("unexpected %s", name)
				}
			}
			if f.git("status", "--porcelain", "-uall") != status || f.git("branch", "--show-current") != branch || f.git("stash", "list") != stash {
				t.Fatal("state changed")
			}
			if action == "pull" && f.git("rev-parse", "origin/main") != f.git("rev-parse", "assets") {
				t.Fatal("did not inspect fetched target")
			}
			if action != "abort" && gitops.BranchRefExists(t.Context(), f.dir.Path, "refs/heads/created") {
				t.Fatal("created branch")
			}
			t.Log("filter marker absent, branch, user files and status unchanged", branch)
		})
	}
}
