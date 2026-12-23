package railmark

import (
	"context"
	"crypto/sha256"
	"fmt"
	"path/filepath"
	"strings"
	"sync"

	"railmark/internal/gitops"
	"railmark/lib/i18n"
)

// Identity combines the import, physical checkout and per-worktree gitdir.
// Branch changes do not change a binding. Replacing the checkout does.
type Repository struct {
	Directory   Directory `json:"directory"`
	ProjectName string    `json:"projectName"`
	Branch      string    `json:"branch"`
	Identity    string    `json:"identity"`
	Issue       string    `json:"issue"`
}

func identify(ctx context.Context, repo Repository, registration string) Repository {
	d := repo.Directory
	repo.Issue = i18n.Text("目录已移动或 Git 仓库无法读取")
	if _, err := gitops.Executable(); err != nil {
		repo.Issue = i18n.ErrorText(err)
		return repo
	}
	out, err := gitops.Run(ctx, d.Path, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--path-format=absolute", "--git-common-dir")
	parts := strings.Split(strings.ReplaceAll(gitops.Line(out), "\r\n", "\n"), "\n")
	if err != nil || len(parts) != 3 || !gitops.IsRoot(d.Path, parts[0]) {
		return repo
	}
	hash := sha256.New()
	fmt.Fprintln(hash, registration, d.ProjectID)
	for _, p := range parts {
		if !filepath.IsAbs(p) {
			return repo
		}
		p = filepath.Clean(p)
		id, err := physicalID(p)
		if err != nil {
			repo.Issue = i18n.Text("无法核实仓库目录身份，请检查文件系统和访问权限")
			return repo
		}
		fmt.Fprintf(hash, "%s\x00%s\n", p, id)
	}
	repo.Directory.Remote = gitops.RemoteURL(ctx, d.Path)
	fmt.Fprint(hash, repo.Directory.Remote)
	if out, err := gitops.Run(ctx, d.Path, "symbolic-ref", "--quiet", "--short", "HEAD"); err == nil {
		repo.Branch = gitops.Line(out)
	}
	repo.Identity = fmt.Sprintf("%x", hash.Sum(nil))
	repo.Issue = ""
	return repo
}

func (s *Store) Repository(ctx context.Context, id int64, path string) (Repository, error) {
	if id == 0 {
		return identify(ctx, Repository{Directory: Directory{Path: path}}, "preview"), nil
	}
	var r Repository
	var key string
	err := s.db.QueryRowContext(ctx, repositoryQuery+" WHERE d.id=?", id).Scan(&r.Directory.ID, &r.Directory.ProjectID, &r.Directory.Path, &key, &r.ProjectName)
	if err != nil {
		return r, err
	}
	return identify(ctx, r, key), nil
}

const repositoryQuery = `SELECT d.id,d.project_id,d.path,k.registration,p.name FROM directories d
 JOIN git_registrations k ON k.directory_id=d.id JOIN projects p ON p.id=d.project_id`

func (s *Store) Repositories(ctx context.Context) ([]Repository, error) {
	rows, err := s.db.QueryContext(ctx, repositoryQuery+" ORDER BY d.id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Repository{}
	keys := []string{}
	for rows.Next() {
		var r Repository
		var key string
		if err = rows.Scan(&r.Directory.ID, &r.Directory.ProjectID, &r.Directory.Path, &key, &r.ProjectName); err != nil {
			return nil, err
		}
		result = append(result, r)
		keys = append(keys, key)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	jobs := make(chan int)
	var wg sync.WaitGroup
	for range min(4, len(result)) {
		wg.Go(func() {
			for i := range jobs {
				result[i] = identify(ctx, result[i], keys[i])
			}
		})
	}
	for i := range result {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	return result, ctx.Err()
}
