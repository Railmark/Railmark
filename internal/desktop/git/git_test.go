package git

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/gitops"
)

func TestGitGuard(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	d := desktop.NewDesk(root)
	desktoptest.Start(t, d)
	if err := d.SelectSpace(1, d.Spaces.Key(1)); err != nil {
		t.Fatal(err)
	}
	defer d.Spaces.Close()
	g := New(d)
	repo := filepath.Join(root, "repo")
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", repo}, args...)...)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatal(err, string(out))
		}
		return strings.TrimSpace(string(out))
	}
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	git("init", "-b", "main")
	git("config", "--local", "core.hooksPath", os.DevNull)
	git("config", "user.name", "QA")
	git("config", "user.email", "qa@example.org")
	write := func(text string) {
		if err := os.WriteFile(filepath.Join(repo, "file"), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	commit := func(text string) { write(text); git("add", "file"); git("commit", "-m", text) }
	commit("base")
	git("switch", "-c", "topic")
	commit("topic")
	git("switch", "main")
	commit("main")
	git("remote", "add", "origin", "https://user:secret@git.example.org/team/web")
	dir, err := d.Spaces.Current().ImportProject(ctx, repo, 0, "checkout")
	if err != nil {
		t.Fatal(err)
	}
	entries, err := g.LocalRepositories(ctx)
	if err != nil || len(entries) != 1 {
		t.Fatal(err)
	}
	target := GitBinding{ProjectID: 8, DirectoryID: dir.ID, Identity: entries[0].Identity}
	setup := func(key string, bindings ...GitBinding) {
		t.Helper()
		if err := g.ConfigureGit(key, 1, true, bindings); err != nil {
			t.Fatal(err)
		}
	}
	setup("alice-1")
	if _, err = g.ReviewGit(ctx, "alice-1", 8, dir.ID, dir.Path, ""); err == nil {
		t.Fatal("unbound checkout allowed")
	}
	setup("alice-1", target)
	review := func() string {
		t.Helper()
		v, err := g.ReviewGit(ctx, "alice-1", 8, dir.ID, dir.Path, "")
		if err != nil || v.Token == "" {
			t.Fatal(v, err)
		}
		return v.Token
	}
	checkout := GitChange{Kind: "checkout", Ref: "refs/heads/topic"}
	blocked := func(ticket string, change GitChange) {
		t.Helper()
		if _, err := g.ApplyGit(ctx, ticket, change); err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatal("unsafe write", err)
		}
	}
	apply := func(ticket string, change GitChange) {
		t.Helper()
		if _, err = g.ApplyGit(ctx, ticket, change); err != nil {
			t.Fatal(err)
		}
	}
	blocked(review(), GitChange{Kind: "delete", Ref: "topic", Force: true})
	if git("branch", "--list", "topic") == "" {
		t.Fatal("force delete without confirmation")
	}
	ticket := review()
	setup("bob-2", target)
	blocked(ticket, checkout)
	setup("alice-1", target)
	ticket = review()
	setup("alice-1")
	blocked(ticket, checkout)
	setup("alice-1", target)
	ticket = review()
	write("dirty")
	blocked(ticket, checkout)
	blocked(review(), checkout)
	if got := git("branch", "--show-current"); got != "main" {
		t.Fatal(got)
	}
	write("main")
	ticket = review()
	git("branch", "new")
	blocked(ticket, checkout)
	ticket = review()
	apply(ticket, checkout)
	blocked(ticket, checkout)
	if git("branch", "--show-current") != "topic" {
		t.Fatal("no checkout")
	}
	git("switch", "main")
	before := git("rev-parse", "HEAD")
	blocked(review(), GitChange{Kind: "merge", Ref: "refs/heads/topic"})
	if !strings.Contains(git("status", "--porcelain"), "UU") {
		t.Fatal("expected merge conflict")
	}
	blocked(review(), checkout)
	abortTicket := review()
	write("additional edits")
	blocked(abortTicket, GitChange{Kind: "abort", Ref: "merge"})
	apply(review(), GitChange{Kind: "abort", Ref: "merge"})
	if before != git("rev-parse", "HEAD") || git("status", "--porcelain") != "" {
		t.Fatal("abort did not recover")
	}
	apply(review(), GitChange{Kind: "create-at", Ref: "refs/heads/main", Name: "safe-create"})
	if git("branch", "--show-current") != "safe-create" {
		t.Fatal("wrong starting branch")
	}
	git("switch", "main")
	ticket = review()
	git("switch", "new")
	blocked(ticket, checkout)
	git("switch", "main")
	beforeConfig := review()
	git("remote", "set-url", "--push", "origin", "https://otro.example.org/web")
	blocked(beforeConfig, checkout)
	if err := gitops.VerifyOrigin(ctx, repo, "push", "main"); err == nil {
		t.Fatal("different push destination accepted")
	}
	ticket = review()
	git("remote", "set-url", "origin", "https://git.example.org:8443/team/web")
	blocked(ticket, checkout)
	if _, err = g.ReviewGit(ctx, "alice-1", 8, dir.ID, dir.Path, ""); err == nil {
		t.Fatal("remote switch not detected")
	}
}
