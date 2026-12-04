package railmark

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestDeliveryGitComparesBoundBranchWithOriginTarget(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("Git is required")
	}
	ctx := t.Context()
	remote, work := t.TempDir(), t.TempDir()
	runGit := func(dir string, args ...string) string {
		t.Helper()
		common := []string{"-C", dir, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Railmark Test",
			"-c", "user.email=railmark@example.invalid", "-c", "commit.gpgSign=false"}
		out, err := exec.CommandContext(ctx, "git", append(common, args...)...).CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %s (%v)", args, out, err)
		}
		return strings.TrimSpace(string(out))
	}
	runGit(remote, "init", "--bare", "--template=", "--initial-branch=main")
	runGit(work, "init", "--template=", "--initial-branch=main")
	runGit(work, "commit", "--allow-empty", "-m", "base")
	runGit(work, "remote", "add", "origin", remote)
	runGit(work, "push", "origin", "main")
	runGit(work, "branch", "develop")
	runGit(work, "switch", "-c", "feature/x")
	runGit(work, "commit", "--allow-empty", "-m", "x1")
	runGit(work, "commit", "--allow-empty", "-m", "x2")
	runGit(work, "switch", "-c", "other", "main")
	runGit(work, "commit", "--allow-empty", "-m", "y1")
	plain := t.TempDir()

	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	version, err := store.SaveVersion(ctx, Version{Name: "20261202", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, work, 0, "订单")
	if err != nil {
		t.Fatal(err)
	}
	plainDir, err := store.ImportProject(ctx, plain, 0, "旧接口")
	if err != nil {
		t.Fatal(err)
	}
	save := func(title string, links ...ProjectLink) int64 {
		t.Helper()
		id, err := store.SaveRequirement(ctx, SaveRequirementInput{VersionID: version, Title: title, State: "in_progress", Projects: links})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	link := func(dirID int64, group, branch, base string) ProjectLink {
		return ProjectLink{DirectoryID: dirID, Group: group, State: "in_progress", Branch: branch, BaseBranch: base}
	}
	bound := save("绑定分支", link(dir.ID, "frontend", "feature/x", "main"), link(dir.ID, "backend", "", "main"))
	local := save("本地目标", link(dir.ID, "frontend", "feature/x", "develop"), link(dir.ID, "backend", "feature/x", ""))
	broken := save("异常", link(dir.ID, "frontend", "feature/x", "nope"), link(plainDir.ID, "backend", "", "main"))

	read := func() map[string]DeliveryGit {
		t.Helper()
		values, err := store.DeliveryGit(ctx, version)
		if err != nil || len(values) != 6 {
			t.Fatalf("unexpected delivery git: %+v (%v)", values, err)
		}
		result := map[string]DeliveryGit{}
		for _, value := range values {
			key := map[int64]string{bound: "bound", local: "local", broken: "broken"}[value.RequirementID] + "/" + value.Group
			result[key] = value
		}
		return result
	}
	expect := func(values map[string]DeliveryGit, key string, count int, base, issue string) {
		t.Helper()
		value := values[key]
		if value.UnmergedCount != count || value.UnmergedBase != base || value.Issue != issue {
			t.Fatalf("%s: got %+v, want count=%d base=%q issue=%q", key, value, count, base, issue)
		}
	}

	values := read()
	expect(values, "bound/frontend", 2, "origin/main", "")
	expect(values, "bound/backend", 1, "origin/main", "")
	expect(values, "local/frontend", 2, "develop", "")
	expect(values, "local/backend", 0, "", "")
	expect(values, "broken/frontend", 0, "", "本地和 origin 都找不到目标合入分支 nope")
	expect(values, "broken/backend", 0, "", "该目录没有可读取的 Git 仓库")
	if values["bound/frontend"].FetchedAt != "" {
		t.Fatalf("reported a fetch time before any fetch: %+v", values["bound/frontend"])
	}

	runGit(work, "push", "origin", "feature/x:refs/heads/topic")
	runGit(remote, "update-ref", "refs/heads/main", runGit(work, "rev-parse", "feature/x"))
	if values := read(); values["bound/frontend"].UnmergedCount != 2 {
		t.Fatalf("delivery git reached the remote without a refresh: %+v", values["bound/frontend"])
	}
	localMain, head := runGit(work, "rev-parse", "main"), runGit(work, "rev-parse", "HEAD")
	state, err := store.RefreshGit(ctx, dir.ID, "main")
	if err != nil || state.FetchError != "" || state.Branch != "other" {
		t.Fatalf("refresh failed: %+v (%v)", state, err)
	}
	if runGit(work, "rev-parse", "main") != localMain || runGit(work, "rev-parse", "HEAD") != head {
		t.Fatal("refresh changed local branches")
	}
	values = read()
	expect(values, "bound/frontend", 0, "origin/main", "")
	expect(values, "bound/backend", 1, "origin/main", "")
	if values["bound/frontend"].FetchedAt == "" {
		t.Fatal("fetch time was not read from FETCH_HEAD after a refresh")
	}

	runGit(work, "remote", "set-url", "origin", filepath.Join(remote, "missing"))
	state, err = store.RefreshGit(ctx, dir.ID, "main")
	if err != nil || state.FetchError != "拉取远端失败，显示的是本地记录" || state.Issue != "" {
		t.Fatalf("offline refresh: %+v (%v)", state, err)
	}
	expect(read(), "bound/frontend", 0, "origin/main", "")

	unlock, err := store.lockGitDirectory(dir.Path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.RefreshGit(ctx, dir.ID, "main"); err == nil {
		t.Fatal("refresh ignored a running Git operation")
	}
	unlock()
}
