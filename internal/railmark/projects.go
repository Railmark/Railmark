package railmark

import (
	"context"

	"railmark/internal/store/project"
)

func (s *Store) PreviewDirectory(ctx context.Context, path string) (DirectoryPreview, error) {
	return project.PreviewDirectory(ctx, s.db, path)
}

func (s *Store) ImportProject(ctx context.Context, path string, projectID int64, name string) (Directory, error) {
	return project.Import(ctx, s.db, path, projectID, name)
}

func (s *Store) RenameProject(ctx context.Context, id int64, name string) error {
	return project.Rename(ctx, s.db, id, name)
}

func (s *Store) ReorderProjects(ctx context.Context, ids []int64) (Workspace, error) {
	return project.Reorder(ctx, s.db, ids)
}

func (s *Store) InspectProjectDirectory(ctx context.Context, path string) (ProjectImportPreview, error) {
	return project.InspectDirectory(ctx, s.db, path)
}

func (s *Store) SaveProjectSettings(ctx context.Context, id int64, input ProjectSettingsInput) error {
	return project.SaveSettings(ctx, s.db, id, input)
}

func (s *Store) ImportProjectWithSettings(ctx context.Context, input ImportProjectInput) (Directory, error) {
	return project.ImportWithSettings(ctx, s.db, input)
}

func (s *Store) BatchImportProjects(ctx context.Context, items []ImportProjectInput) ([]Directory, error) {
	return project.BatchImport(ctx, s.db, items)
}

func (s *Store) RemoveDirectory(ctx context.Context, id int64) error {
	return project.RemoveDirectory(ctx, s.db, id)
}

func (s *Store) RemoveProject(ctx context.Context, id int64) error {
	return project.RemoveProject(ctx, s.db, id)
}
