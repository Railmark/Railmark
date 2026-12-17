package railmark

import (
	"context"
	"crypto/sha256"
	"fmt"
	"os"
	"strings"
	"sync"
	"syscall"

	"railmark/internal/gitops"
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
	repo.Issue = "目录已移动或 Git 仓库无法读取"
	out, err := gitops.Run(ctx, d.Path, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--path-format=absolute", "--git-common-dir")
	parts := strings.Split(gitops.Line(out), "\n")
	if err != nil || len(parts) != 3 || parts[0] != d.Path {
		return repo
	}
	hash := sha256.New()
	fmt.Fprintln(hash, registration, d.ProjectID)
	for _, p := range parts {
		stat, err := os.Stat(p)
		if err != nil {
			return repo
		}
		sys := stat.Sys().(*syscall.Stat_t)
		fmt.Fprintf(hash, "%s\x00%d:%d\n", p, sys.Dev, sys.Ino)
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
