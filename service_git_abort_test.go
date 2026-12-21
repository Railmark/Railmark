package main

import (
	"os/exec"
	"strings"
	"testing"
)

func TestG8AbortCapability(t *testing.T) {
	for _, scenario := range []string{"merge", "autostash", "unknown-base", "cherry-pick", "rebase", "revert", "external-edit", "changed-recovery-head"} {
		t.Run(scenario, func(t *testing.T) {
			f := newLab(t, true)
			f.write("conflict", "base\n")
			f.write("notes", "base notes\n")
			f.git("add", ".")
			f.git("commit", "-m", "base")
			base := f.git("rev-parse", "HEAD")
			f.write("notes", "previously saved\n")
			f.git("stash", "push")
			f.git("switch", "-c", "change")
			f.write("conflict", "their version\n")
			f.git("commit", "-am", "change")
			f.git("switch", "main")
			f.write("conflict", "our version\n")
			f.git("commit", "-am", "main")

			op := "merge"
			args := []string{"merge", "change"}
			switch scenario {
			case "autostash":
				f.write("notes", "unsaved notes\n")
				args = []string{"merge", "--autostash", "change"}
			case "cherry-pick", "rebase", "revert":
				op = scenario
				args = []string{op, "change"}
			}
			cmd := exec.Command("git", append([]string{"-C", f.dir.Path}, args...)...)
			conflict, err := cmd.CombinedOutput()
			if err == nil || !strings.Contains(string(conflict), "CONFLICT") {
				t.Fatalf("expected native conflict, got %v %s", err, conflict)
			}
			if scenario == "unknown-base" {
				f.git("update-ref", "ORIG_HEAD", base)
			}

			review := f.review()
			snapshot := review.Snapshot
			allowed := scenario == "merge" || scenario == "external-edit" || scenario == "changed-recovery-head"
			if snapshot.InProgressOp != op || snapshot.AbortAllowed != allowed {
				t.Fatalf("operation=%q abort=%v issue=%q", snapshot.InProgressOp, snapshot.AbortAllowed, snapshot.AbortIssue)
			}
			if !allowed && !strings.Contains(snapshot.AbortIssue, "外部 Git 客户端") {
				t.Fatalf("missing external client guidance: %q", snapshot.AbortIssue)
			}
			if len(snapshot.Commits) == 0 || len(snapshot.Branches) == 0 {
				t.Fatal("history or branches unavailable")
			}

			if scenario == "external-edit" {
				f.write("conflict", "unsubmitted resolution\n")
			}
			if scenario == "changed-recovery-head" {
				f.git("update-ref", "ORIG_HEAD", base)
			}
			unchanged := f.unchanged("conflict", "notes")
			ref := f.git("rev-parse", "--abbrev-ref", "HEAD")
			head := f.git("rev-parse", "HEAD")
			stashes := f.git("stash", "list", "--format=%H")
			status := f.git("status", "--porcelain=v2")
			var autostash string
			if scenario == "autostash" {
				autostash = f.git("rev-parse", "--verify", "MERGE_AUTOSTASH")
			}

			_, err = f.g.ApplyGit(t.Context(), review.Token, GitChange{Kind: "abort", Ref: op})
			if scenario == "merge" {
				mustLab(t, err)
				if status := f.git("status", "--porcelain=v2"); status != "" {
					t.Fatalf("dirty working tree after merge abort: %q", status)
				}
				if restored := f.git("rev-parse", "HEAD"); restored != head {
					t.Fatalf("merge abort changed HEAD from %s to %s", head, restored)
				}
				if content := f.git("show", "HEAD:conflict"); content != "our version" {
					t.Fatalf("merge abort changed the committed file: %q", content)
				}
				if operation := f.review().Snapshot.InProgressOp; operation != "" {
					t.Fatalf("operation still in progress after merge abort: %q", operation)
				}
				t.Logf("allowed merge abort, HEAD=%s index=%q", head, f.git("ls-files", "--stage"))
			} else {
				unchanged(err)
				if f.git("status", "--porcelain=v2") != status || f.review().Snapshot.InProgressOp != op {
					t.Fatal("conflict status changed after refusal")
				}
				if autostash != "" && f.git("rev-parse", "--verify", "MERGE_AUTOSTASH") != autostash {
					t.Fatal("autostash was changed")
				}
			}
			if f.git("rev-parse", "--abbrev-ref", "HEAD") != ref || f.git("stash", "list", "--format=%H") != stashes {
				t.Fatal("branch or stash history changed")
			}
			t.Logf("scenario=%s branch=%s stashes=%q autostash=%s", scenario, ref, stashes, autostash)
		})
	}
}
