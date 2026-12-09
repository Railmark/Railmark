package railmark

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

func migrateProjectSettings(tx *sql.Tx) error {
	columns := [][2]string{
		{"default_group", "TEXT NOT NULL DEFAULT ''"},
		{"default_base_branch", "TEXT NOT NULL DEFAULT ''"},
		{"branch_prefix", "TEXT NOT NULL DEFAULT ''"},
		{"verify_command", "TEXT NOT NULL DEFAULT ''"},
	}
	for _, col := range columns {
		var exists bool
		if err := tx.QueryRow("SELECT EXISTS (SELECT 1 FROM pragma_table_info('projects') WHERE name=?)", col[0]).Scan(&exists); err != nil {
			return err
		}
		if exists {
			continue
		}
		if _, err := tx.Exec("ALTER TABLE projects ADD COLUMN " + col[0] + " " + col[1]); err != nil {
			return err
		}
	}
	return nil
}

func normalizeProjectSettings(input *ProjectSettingsInput) error {
	input.Name = strings.TrimSpace(input.Name)
	input.DefaultGroup = strings.TrimSpace(input.DefaultGroup)
	input.DefaultBaseBranch = strings.TrimSpace(input.DefaultBaseBranch)
	input.BranchPrefix = strings.TrimSpace(input.BranchPrefix)
	input.VerifyCommand = strings.TrimSpace(input.VerifyCommand)
	if input.DefaultGroup != "" && input.DefaultGroup != "frontend" && input.DefaultGroup != "backend" {
		return errors.New("无效的默认归属分组")
	}
	return nil
}

func (s *Store) SaveProjectSettings(ctx context.Context, id int64, input ProjectSettingsInput) error {
	if err := normalizeProjectSettings(&input); err != nil {
		return err
	}
	if input.Name == "" {
		return errors.New("请填写项目名称")
	}
	result, err := s.db.ExecContext(ctx,
		"UPDATE projects SET name=?, default_group=?, default_base_branch=?, branch_prefix=?, verify_command=? WHERE id=?",
		input.Name, input.DefaultGroup, input.DefaultBaseBranch, input.BranchPrefix, input.VerifyCommand, id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return errors.New("项目已不存在")
	}
	return nil
}

func applyProjectDefaults(ctx context.Context, tx *sql.Tx, projectID int64, settings ProjectSettingsInput, overwrite bool) error {
	if settings.DefaultGroup == "" && settings.DefaultBaseBranch == "" && settings.BranchPrefix == "" && settings.VerifyCommand == "" {
		return nil
	}
	if overwrite {
		_, err := tx.ExecContext(ctx,
			"UPDATE projects SET default_group=?, default_base_branch=?, branch_prefix=?, verify_command=? WHERE id=?",
			settings.DefaultGroup, settings.DefaultBaseBranch, settings.BranchPrefix, settings.VerifyCommand, projectID)
		return err
	}
	_, err := tx.ExecContext(ctx, `UPDATE projects SET
		default_group = CASE WHEN default_group='' THEN ? ELSE default_group END,
		default_base_branch = CASE WHEN default_base_branch='' THEN ? ELSE default_base_branch END,
		branch_prefix = CASE WHEN branch_prefix='' THEN ? ELSE branch_prefix END,
		verify_command = CASE WHEN verify_command='' THEN ? ELSE verify_command END
		WHERE id=?`,
		settings.DefaultGroup, settings.DefaultBaseBranch, settings.BranchPrefix, settings.VerifyCommand, projectID)
	return err
}

func importProjectInTx(ctx context.Context, tx *sql.Tx, probe scannedDirectory, input ImportProjectInput) (Directory, error) {
	settings := ProjectSettingsInput{
		Name:              input.Name,
		DefaultGroup:      input.DefaultGroup,
		DefaultBaseBranch: input.DefaultBaseBranch,
		BranchPrefix:      input.BranchPrefix,
		VerifyCommand:     input.VerifyCommand,
	}
	if err := normalizeProjectSettings(&settings); err != nil {
		return Directory{}, err
	}
	match, err := matchDirectory(ctx, tx, probe)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return Directory{}, err
	}
	existedProject := input.ProjectID != 0 || match.ProjectID != 0
	dir, err := saveDirectory(ctx, tx, probe, input.ProjectID, settings.Name)
	if err != nil {
		return Directory{}, err
	}
	if err := applyProjectDefaults(ctx, tx, dir.ProjectID, settings, !existedProject); err != nil {
		return Directory{}, err
	}
	return dir, nil
}

func (s *Store) ImportProjectWithSettings(ctx context.Context, input ImportProjectInput) (Directory, error) {
	probe, err := inspectDirectory(ctx, input.Path)
	if err != nil {
		return Directory{}, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Directory{}, err
	}
	defer tx.Rollback()
	dir, err := importProjectInTx(ctx, tx, probe, input)
	if err != nil {
		return Directory{}, err
	}
	return dir, tx.Commit()
}

func (s *Store) BatchImportProjects(ctx context.Context, items []ImportProjectInput) ([]Directory, error) {
	if len(items) == 0 {
		return nil, errors.New("请至少选择一个仓库")
	}
	probes := make([]scannedDirectory, len(items))
	for i, item := range items {
		probe, err := inspectDirectory(ctx, item.Path)
		if err != nil {
			return nil, err
		}
		probes[i] = probe
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	out := make([]Directory, 0, len(items))
	for i, item := range items {
		dir, err := importProjectInTx(ctx, tx, probes[i], item)
		if err != nil {
			return nil, err
		}
		out = append(out, dir)
	}
	return out, tx.Commit()
}
