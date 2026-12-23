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

func normalizeSettings(input *model.ProjectSettingsInput) error {
	input.Name = strings.TrimSpace(input.Name)
	input.DefaultGroup = strings.TrimSpace(input.DefaultGroup)
	input.DefaultBaseBranch = strings.TrimSpace(input.DefaultBaseBranch)
	input.BranchPrefix = strings.TrimSpace(input.BranchPrefix)
	input.VerifyCommand = strings.TrimSpace(input.VerifyCommand)
	if input.DefaultGroup != "" && input.DefaultGroup != "frontend" && input.DefaultGroup != "backend" {
		return i18n.New("无效的默认归属分组")
	}
	return nil
}

func SaveSettings(ctx context.Context, db *sql.DB, id int64, input model.ProjectSettingsInput) error {
	if err := normalizeSettings(&input); err != nil {
		return err
	}
	if input.Name == "" {
		return i18n.New("请填写项目名称")
	}
	result, err := db.ExecContext(ctx,
		"UPDATE projects SET name=?, default_group=?, default_base_branch=?, branch_prefix=?, verify_command=? WHERE id=?",
		input.Name, input.DefaultGroup, input.DefaultBaseBranch, input.BranchPrefix, input.VerifyCommand, id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return i18n.New("项目已不存在")
	}
	return nil
}

func applyProjectDefaults(ctx context.Context, tx *sql.Tx, projectID int64, settings model.ProjectSettingsInput, overwrite bool) error {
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

func importProjectInTx(ctx context.Context, tx *sql.Tx, probe gitops.ScannedDirectory, input model.ImportProjectInput) (model.Directory, error) {
	settings := model.ProjectSettingsInput{
		Name:              input.Name,
		DefaultGroup:      input.DefaultGroup,
		DefaultBaseBranch: input.DefaultBaseBranch,
		BranchPrefix:      input.BranchPrefix,
		VerifyCommand:     input.VerifyCommand,
	}
	if err := normalizeSettings(&settings); err != nil {
		return model.Directory{}, err
	}
	match, err := workspace.MatchDirectory(ctx, tx, probe)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return model.Directory{}, err
	}
	existedProject := input.ProjectID != 0 || match.ProjectID != 0
	dir, err := workspace.SaveDirectory(ctx, tx, probe, input.ProjectID, settings.Name)
	if err != nil {
		return model.Directory{}, err
	}
	if err := applyProjectDefaults(ctx, tx, dir.ProjectID, settings, !existedProject); err != nil {
		return model.Directory{}, err
	}
	return dir, nil
}

func ImportWithSettings(ctx context.Context, db *sql.DB, input model.ImportProjectInput) (model.Directory, error) {
	probe, err := gitops.InspectDirectory(ctx, input.Path)
	if err != nil {
		return model.Directory{}, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Directory{}, err
	}
	defer tx.Rollback()
	dir, err := importProjectInTx(ctx, tx, probe, input)
	if err != nil {
		return model.Directory{}, err
	}
	return dir, tx.Commit()
}

func BatchImport(ctx context.Context, db *sql.DB, items []model.ImportProjectInput) ([]model.Directory, error) {
	if len(items) == 0 {
		return nil, i18n.New("请至少选择一个仓库")
	}
	probes := make([]gitops.ScannedDirectory, len(items))
	for i, item := range items {
		probe, err := gitops.InspectDirectory(ctx, item.Path)
		if err != nil {
			return nil, err
		}
		probes[i] = probe
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	out := make([]model.Directory, 0, len(items))
	for i, item := range items {
		dir, err := importProjectInTx(ctx, tx, probes[i], item)
		if err != nil {
			return nil, err
		}
		out = append(out, dir)
	}
	return out, tx.Commit()
}
