package workspace

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/lib/i18n"
)

func MatchDirectory(ctx context.Context, db sqlite.Queryer, probe gitops.ScannedDirectory) (model.Directory, error) {
	d, err := ScanDirectory(db.QueryRowContext(ctx, DirectorySelect+" WHERE path=?", probe.Path))
	if err == nil || !errors.Is(err, sql.ErrNoRows) {
		return d, err
	}
	d, err = ScanDirectory(db.QueryRowContext(ctx, DirectorySelect+
		" WHERE (common_dir <> '' AND common_dir=?) OR (remote <> '' AND remote=?) ORDER BY common_dir=? DESC, id LIMIT 1",
		probe.CommonDir, probe.Remote, probe.CommonDir))
	return model.Directory{ProjectID: d.ProjectID}, err
}

// NextProjectSortOrder puts a new project after every existing one.
func NextProjectSortOrder(ctx context.Context, tx *sql.Tx) (int64, error) {
	var next int64
	err := tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM projects").Scan(&next)
	return next, err
}

func SaveDirectory(ctx context.Context, tx *sql.Tx, probe gitops.ScannedDirectory, projectID int64, name string) (model.Directory, error) {
	match, err := MatchDirectory(ctx, tx, probe)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return model.Directory{}, err
	}
	if projectID != 0 && match.ProjectID != 0 && match.ProjectID != projectID {
		return model.Directory{}, i18n.New("这个目录已归属其他项目")
	}
	if match.ID != 0 {
		return match, nil
	}
	if projectID == 0 {
		projectID = match.ProjectID
	}
	if projectID == 0 {
		name = strings.TrimSpace(name)
		if name == "" {
			name = probe.Name
		}
		sortOrder, err := NextProjectSortOrder(ctx, tx)
		if err != nil {
			return model.Directory{}, err
		}
		result, err := tx.ExecContext(ctx, "INSERT INTO projects (name, sort_order) VALUES (?, ?)", name, sortOrder)
		if err != nil {
			return model.Directory{}, err
		}
		projectID, err = result.LastInsertId()
		if err != nil {
			return model.Directory{}, err
		}
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO directories (project_id, path, remote, common_dir) VALUES (?, ?, ?, ?)",
		projectID, probe.Path, probe.Remote, probe.CommonDir)
	if err != nil {
		return model.Directory{}, err
	}
	id, err := result.LastInsertId()
	return model.Directory{ID: id, ProjectID: projectID, Path: probe.Path, Remote: probe.Remote}, err
}
