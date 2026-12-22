package railmark

import (
	"context"

	"railmark/internal/store/version"
)

func (s *Store) SaveVersion(ctx context.Context, input Version) (int64, error) {
	return version.Save(ctx, s.db, input)
}

func (s *Store) SelectVersion(ctx context.Context, id int64) error {
	return version.Select(ctx, s.db, id)
}

func (s *Store) ReorderVersions(ctx context.Context, placements []VersionPlacement) (Workspace, error) {
	return version.Reorder(ctx, s.db, placements)
}

func (s *Store) PinVersion(ctx context.Context, id int64, pinned bool, expectedRevision int64) (Workspace, error) {
	return version.Pin(ctx, s.db, id, pinned, expectedRevision)
}

func (s *Store) VersionSortMode(ctx context.Context) (string, error) {
	return version.SortMode(ctx, s.db)
}

func (s *Store) SetVersionSortMode(ctx context.Context, mode string) error {
	return version.SetSortMode(ctx, s.db, mode)
}

func (s *Store) UpdateVersionHealth(ctx context.Context, id int64, health string, expectedRevision int64) (Workspace, error) {
	return version.UpdateHealth(ctx, s.db, id, health, expectedRevision)
}

func (s *Store) DeleteVersion(ctx context.Context, id int64, name string, requirementCount int, expectedRevision int64) (Workspace, error) {
	return version.Delete(ctx, s.db, id, name, requirementCount, expectedRevision)
}
