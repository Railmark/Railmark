package railmark

import (
	"context"
	"database/sql"

	"railmark/internal/gitops"
	"railmark/internal/store/settings"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
)

type Store struct {
	db        *sql.DB
	gitLocker gitops.Locker
}

func Open(path string) (*Store, error) {
	return OpenRegistered(path, "", 0)
}

func OpenRegistered(path, key string, id int64) (*Store, error) {
	db, err := sqlite.OpenRegistered(path, key, id)
	if err != nil {
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) Workspace(ctx context.Context) (Workspace, error) {
	return workspace.ReadFromDB(ctx, s.db)
}

func (s *Store) Directory(ctx context.Context, id int64) (Directory, error) {
	return workspace.Directory(ctx, s.db, id)
}

func (s *Store) Appearance(ctx context.Context) (string, error) {
	return settings.Appearance(ctx, s.db)
}

func (s *Store) SetAppearance(ctx context.Context, mode string) error {
	return settings.SetAppearance(ctx, s.db, mode)
}

func (s *Store) AppIcon(ctx context.Context) (string, error) {
	return settings.AppIcon(ctx, s.db)
}

func (s *Store) SetAppIcon(ctx context.Context, mode string) error {
	return settings.SetAppIcon(ctx, s.db, mode)
}

func (s *Store) AutomationProvider(ctx context.Context) (string, error) {
	return settings.AutomationProvider(ctx, s.db)
}

func (s *Store) SetAutomationProvider(ctx context.Context, provider string) error {
	return settings.SetAutomationProvider(ctx, s.db, provider)
}

func (s *Store) SetProjectGrouping(ctx context.Context, enabled bool) error {
	return settings.SetProjectGrouping(ctx, s.db, enabled)
}
