package project_test

import (
	"database/sql"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"

	"railmark/internal/model"
	"railmark/internal/store/project"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
)

func openProjectDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sqlite.Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func initTestRepo(t *testing.T, dir, remote string) {
	t.Helper()
	run := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	run("init", "-b", "main")
	run("config", "user.email", "test@railmark.dev")
	run("config", "user.name", "Railmark Test")
	if err := os.WriteFile(filepath.Join(dir, "README.md"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	run("add", "README.md")
	run("commit", "-m", "init")
	if remote != "" {
		run("remote", "add", "origin", remote)
	}
}

func TestInspectProjectDirectorySingleRepo(t *testing.T) {
	db := openProjectDB(t)
	repo := filepath.Join(t.TempDir(), "web-app")
	if err := os.MkdirAll(repo, 0o755); err != nil {
		t.Fatal(err)
	}
	initTestRepo(t, repo, "git@github.com:org/web-app.git")
	if err := os.WriteFile(filepath.Join(repo, "pnpm-lock.yaml"), []byte(""), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "package.json"), []byte(`{
		"dependencies": {"react": "^19.0.0"},
		"scripts": {"ci": "tsc", "test": "vitest"}
	}`), 0o644); err != nil {
		t.Fatal(err)
	}

	preview, err := project.InspectDirectory(t.Context(), db, repo)
	if err != nil {
		t.Fatal(err)
	}
	if !preview.IsGit || preview.Branch != "main" || preview.DefaultBaseBranch != "main" {
		t.Fatalf("unexpected git preview: %+v", preview)
	}
	if preview.DirtyCount != 2 {
		t.Fatalf("expected 2 dirty files, got %d", preview.DirtyCount)
	}
	if preview.SuggestedGroup != "frontend" {
		t.Fatalf("expected frontend group, got %q", preview.SuggestedGroup)
	}
	if !slices.Contains(preview.VerifyCandidates, "pnpm ci") || !slices.Contains(preview.VerifyCandidates, "pnpm test") {
		t.Fatalf("unexpected verify candidates: %v", preview.VerifyCandidates)
	}
}

func TestInspectParentDirAndBatchImport(t *testing.T) {
	db := openProjectDB(t)
	parent := t.TempDir()
	front := filepath.Join(parent, "ui-web")
	back := filepath.Join(parent, "api-srv")
	other := filepath.Join(parent, "notes")
	for _, p := range []string{front, back, other} {
		if err := os.MkdirAll(p, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	initTestRepo(t, front, "https://github.com/org/ui-web.git")
	if err := os.WriteFile(filepath.Join(front, "vite.config.ts"), []byte(""), 0o644); err != nil {
		t.Fatal(err)
	}
	initTestRepo(t, back, "https://github.com/org/api-srv.git")
	if err := os.WriteFile(filepath.Join(back, "go.mod"), []byte("module api-srv\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	if _, err := project.ImportWithSettings(t.Context(), db, model.ImportProjectInput{
		Path: front, Name: "ui-web", DefaultGroup: "frontend", DefaultBaseBranch: "main", BranchPrefix: "feat/",
	}); err != nil {
		t.Fatal(err)
	}

	preview, err := project.InspectDirectory(t.Context(), db, parent)
	if err != nil {
		t.Fatal(err)
	}
	if preview.IsGit || len(preview.ChildRepos) != 2 {
		t.Fatalf("expected non-git parent with 2 child repos, got %+v", preview)
	}
	var seenFront, seenBack bool
	for _, r := range preview.ChildRepos {
		if r.Name == "ui-web" && r.AlreadyImported && r.SuggestedGroup == "frontend" {
			seenFront = true
		}
		if r.Name == "api-srv" && !r.AlreadyImported && r.SuggestedGroup == "backend" && r.VerifyCommand == "go test ./..." {
			seenBack = true
		}
	}
	if !seenFront || !seenBack {
		t.Fatalf("unexpected child repos: %+v", preview.ChildRepos)
	}

	dirs, err := project.BatchImport(t.Context(), db, []model.ImportProjectInput{{
		Path: back, Name: "api-srv", DefaultGroup: "backend", DefaultBaseBranch: "main",
		BranchPrefix: "fix/", VerifyCommand: "go test ./...",
	}})
	if err != nil || len(dirs) != 1 {
		t.Fatalf("batch import failed: dirs=%+v err=%v", dirs, err)
	}
	if err := project.SaveSettings(t.Context(), db, dirs[0].ProjectID, model.ProjectSettingsInput{
		Name: "API Service", DefaultGroup: "backend", DefaultBaseBranch: "develop", BranchPrefix: "feat/", VerifyCommand: "go test ./...",
	}); err != nil {
		t.Fatal(err)
	}
	ws, err := workspace.ReadFromDB(t.Context(), db)
	if err != nil {
		t.Fatal(err)
	}
	if ws.Projects[1].Name != "API Service" || ws.Projects[1].DefaultBaseBranch != "develop" || ws.Projects[1].VerifyCommand != "go test ./..." {
		t.Fatalf("unexpected saved settings: %+v", ws.Projects[1])
	}
}

func TestLegacyProjectsSchemaMigration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.sqlite3")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL); INSERT INTO projects (id, name) VALUES (1, 'legacy');`); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()

	db, err = sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ws, err := workspace.ReadFromDB(t.Context(), db)
	if err != nil {
		t.Fatal(err)
	}
	if len(ws.Projects) != 1 || ws.Projects[0].Name != "legacy" || ws.Projects[0].DefaultGroup != "" {
		t.Fatalf("unexpected migrated project: %+v", ws.Projects)
	}
}
