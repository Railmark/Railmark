package project

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/store/workspace"
)

func InspectDirectory(ctx context.Context, db *sql.DB, path string) (model.ProjectImportPreview, error) {
	probe, err := gitops.InspectDirectory(ctx, path)
	if err != nil {
		return model.ProjectImportPreview{}, err
	}
	preview := model.ProjectImportPreview{
		Path:             probe.Path,
		Name:             probe.Name,
		Remote:           probe.Remote,
		Branch:           probe.Branch,
		VerifyCandidates: []string{},
		ChildRepos:       []model.ScannedRepoPreview{},
	}
	if _, err := gitops.Run(ctx, probe.Path, "rev-parse", "--show-toplevel"); err == nil {
		preview.IsGit = true
		preview.DirtyCount = gitops.CountDirty(ctx, probe.Path)
		preview.DefaultBaseBranch = gitops.DetectDefaultBaseBranch(ctx, probe.Path, probe.Branch)
		preview.SuggestedGroup = detectProjectGroup(probe.Path)
		preview.SuggestedPrefix = "feat/"
		preview.VerifyCandidates = detectVerifyCandidates(probe.Path)
	} else {
		preview.ChildRepos = scanChildRepos(ctx, db, probe.Path)
	}
	if d, err := workspace.MatchDirectory(ctx, db, probe); err == nil && d.ProjectID != 0 {
		preview.MatchedProjectID = d.ProjectID
		preview.MatchedDirectoryID = d.ID
		_ = db.QueryRowContext(ctx, "SELECT name FROM projects WHERE id=?", d.ProjectID).Scan(&preview.MatchedProjectName)
		if preview.MatchedProjectName != "" {
			preview.Name = preview.MatchedProjectName
		}
	}
	return preview, nil
}

func fileExists(dir string, names ...string) bool {
	for _, name := range names {
		if _, err := os.Stat(filepath.Join(dir, name)); err == nil {
			return true
		}
	}
	return false
}

func readPackageJSON(root string) (scripts map[string]string, deps map[string]any) {
	raw, err := os.ReadFile(filepath.Join(root, "package.json"))
	if err != nil {
		return nil, nil
	}
	var pkg struct {
		Scripts map[string]string `json:"scripts"`
		Deps    map[string]any    `json:"dependencies"`
		DevDeps map[string]any    `json:"devDependencies"`
	}
	if json.Unmarshal(raw, &pkg) != nil {
		return nil, nil
	}
	merged := map[string]any{}
	for k, v := range pkg.Deps {
		merged[k] = v
	}
	for k, v := range pkg.DevDeps {
		merged[k] = v
	}
	return pkg.Scripts, merged
}

func detectProjectGroup(root string) string {
	hasFrontendConfig := fileExists(root, "next.config.ts", "next.config.mjs", "next.config.js",
		"vite.config.ts", "vite.config.js", "nuxt.config.ts", "vue.config.js")
	hasBackendConfig := fileExists(root, "go.mod", "pom.xml", "build.gradle", "build.gradle.kts", "Cargo.toml", "pyproject.toml", "requirements.txt")
	_, deps := readPackageJSON(root)
	hasFrontendDep := false
	for _, pkg := range []string{"react", "vue", "next", "nuxt", "svelte", "vite"} {
		if _, ok := deps[pkg]; ok {
			hasFrontendDep = true
			break
		}
	}
	if (hasFrontendConfig || hasFrontendDep) && !hasBackendConfig {
		return "frontend"
	}
	if hasBackendConfig && !hasFrontendConfig && !hasFrontendDep {
		return "backend"
	}
	if hasFrontendConfig && hasBackendConfig {
		return ""
	}
	return ""
}

func detectPackageRunner(root string) string {
	switch {
	case fileExists(root, "pnpm-lock.yaml"):
		return "pnpm "
	case fileExists(root, "yarn.lock"):
		return "yarn "
	case fileExists(root, "bun.lock", "bun.lockb"):
		return "bun run "
	default:
		return "npm run "
	}
}

func detectVerifyCandidates(root string) []string {
	var out []string
	seen := map[string]bool{}
	add := func(cmd string) {
		if cmd == "" || seen[cmd] || len(out) >= 4 {
			return
		}
		seen[cmd] = true
		out = append(out, cmd)
	}
	scripts, _ := readPackageJSON(root)
	if len(scripts) > 0 {
		runner := detectPackageRunner(root)
		for _, name := range []string{"ci", "typecheck", "check", "test", "lint", "build"} {
			if _, ok := scripts[name]; ok {
				add(runner + name)
			}
		}
	}
	if fileExists(root, "go.mod") {
		add("go test ./...")
	}
	if fileExists(root, "Cargo.toml") {
		add("cargo test")
	}
	if fileExists(root, "pom.xml") {
		add("mvn test")
	}
	if fileExists(root, "pyproject.toml") {
		add("pytest")
	}
	if out == nil {
		return []string{}
	}
	return out
}

func scanChildRepos(ctx context.Context, db *sql.DB, parent string) []model.ScannedRepoPreview {
	entries, err := os.ReadDir(parent)
	if err != nil {
		return []model.ScannedRepoPreview{}
	}
	repos := []model.ScannedRepoPreview{}
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") || entry.Name() == "node_modules" {
			continue
		}
		childPath := filepath.Join(parent, entry.Name())
		if !fileExists(childPath, ".git") {
			continue
		}
		probe, err := gitops.InspectDirectory(ctx, childPath)
		if err != nil {
			continue
		}
		item := model.ScannedRepoPreview{
			Path:              probe.Path,
			Name:              probe.Name,
			Remote:            probe.Remote,
			Branch:            probe.Branch,
			SuggestedGroup:    detectProjectGroup(probe.Path),
			DefaultBaseBranch: gitops.DetectDefaultBaseBranch(ctx, probe.Path, probe.Branch),
		}
		if candidates := detectVerifyCandidates(probe.Path); len(candidates) > 0 {
			item.VerifyCommand = candidates[0]
		}
		if d, err := workspace.MatchDirectory(ctx, db, probe); err == nil && d.ProjectID != 0 {
			item.MatchedProjectID = d.ProjectID
			item.AlreadyImported = d.ID != 0
			_ = db.QueryRowContext(ctx, "SELECT name FROM projects WHERE id=?", d.ProjectID).Scan(&item.MatchedProjectName)
		}
		repos = append(repos, item)
		if len(repos) >= 50 {
			break
		}
	}
	return repos
}
