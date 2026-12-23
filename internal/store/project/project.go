package project

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

func PreviewDirectory(ctx context.Context, db *sql.DB, path string) (model.DirectoryPreview, error) {
	probe, err := gitops.InspectDirectory(ctx, path)
	if err != nil {
		return model.DirectoryPreview{}, err
	}
	d, err := workspace.MatchDirectory(ctx, db, probe)
	if errors.Is(err, sql.ErrNoRows) {
		return probe.DirectoryPreview, nil
	}
	if err != nil {
		return model.DirectoryPreview{}, err
	}
	if d.ProjectID != 0 {
		probe.ProjectID, probe.DirectoryID = d.ProjectID, d.ID
		err = db.QueryRowContext(ctx, "SELECT name FROM projects WHERE id=?", d.ProjectID).Scan(&probe.Name)
	}
	return probe.DirectoryPreview, err
}

func Import(ctx context.Context, db *sql.DB, path string, projectID int64, name string) (model.Directory, error) {
	probe, err := gitops.InspectDirectory(ctx, path)
	if err != nil {
		return model.Directory{}, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Directory{}, err
	}
	defer tx.Rollback()
	d, err := workspace.SaveDirectory(ctx, tx, probe, projectID, name)
	if err != nil {
		return model.Directory{}, err
	}
	return d, tx.Commit()
}

func Rename(ctx context.Context, db *sql.DB, id int64, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return i18n.New("请填写项目名称")
	}
	result, err := db.ExecContext(ctx, "UPDATE projects SET name=? WHERE id=?", name, id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return i18n.New("项目已不存在")
	}
	return nil
}

func ResolveDirectory(ctx context.Context, db *sql.DB, directoryID int64, path string) (model.Directory, error) {
	if directoryID != 0 {
		return workspace.Directory(ctx, db, directoryID)
	}
	canonical, err := model.CanonicalDirectory(path)
	return model.Directory{Path: canonical}, err
}
