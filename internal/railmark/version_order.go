package railmark

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"
)

// The position of each mode is its value in the preferences table.
var versionSortModes = [...]string{"custom", "created", "name"}

type VersionPlacement struct {
	ID    int64  `json:"id"`
	State string `json:"state"`
}

func migrateVersionSchema(tx *sql.Tx) error {
	added, err := addVersionColumn(tx, "sort_order", "INTEGER NOT NULL DEFAULT 0")
	if err != nil {
		return err
	}
	if err := addVersionColumnOnly(tx, "pinned", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	if added {
		return backfillVersionOrder(tx)
	}
	return nil
}

func addVersionColumn(tx *sql.Tx, name, definition string) (bool, error) {
	var exists bool
	if err := tx.QueryRow("SELECT EXISTS (SELECT 1 FROM pragma_table_info('versions') WHERE name=?)", name).Scan(&exists); err != nil {
		return false, err
	}
	if exists {
		return false, nil
	}
	_, err := tx.Exec("ALTER TABLE versions ADD COLUMN " + name + " " + definition)
	return err == nil, err
}

func addVersionColumnOnly(tx *sql.Tx, name, definition string) error {
	_, err := addVersionColumn(tx, name, definition)
	return err
}

func backfillVersionOrder(tx *sql.Tx) error {
	rows, err := tx.Query("SELECT id, state FROM versions ORDER BY state, id DESC")
	if err != nil {
		return err
	}
	defer rows.Close()

	order := map[string]int64{}
	type row struct {
		id    int64
		state string
	}
	var items []row
	for rows.Next() {
		var item row
		if err := rows.Scan(&item.id, &item.state); err != nil {
			return err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, item := range items {
		_, err := tx.Exec("UPDATE versions SET sort_order=? WHERE id=?", order[item.state], item.id)
		if err != nil {
			return err
		}
		order[item.state]++
	}
	return nil
}

func normalizeVersion(input *Version) error {
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	if input.Name == "" {
		return errors.New("请填写版本名称")
	}
	return validateVersionStateAndDates(input.State, input.StartDate, input.ReleaseDate)
}

func validateVersionStateAndDates(state, startDate, releaseDate string) error {
	if state != "open" && state != "released" {
		return errors.New("请选择有效的版本状态")
	}
	for _, date := range []string{startDate, releaseDate} {
		if date != "" {
			if _, err := time.Parse(time.DateOnly, date); err != nil {
				return errors.New("版本日期格式有误")
			}
		}
	}
	if startDate != "" && releaseDate != "" && startDate > releaseDate {
		return errors.New("发布日期需晚于或等于开始日期")
	}
	return nil
}

func nextSortOrder(ctx context.Context, db queryer, state string, excludeID int64) (int64, error) {
	var min sql.NullInt64
	err := db.QueryRowContext(ctx, "SELECT MIN(sort_order) FROM versions WHERE state=? AND id<>?", state, excludeID).Scan(&min)
	if err != nil {
		return 0, err
	}
	if !min.Valid {
		return 0, nil
	}
	return min.Int64 - 1, nil
}

func versionSortModeName(value int) string {
	if value < 0 || value >= len(versionSortModes) {
		return versionSortModes[0]
	}
	return versionSortModes[value]
}

func (s *Store) VersionSortMode(ctx context.Context) (string, error) {
	var value int
	err := s.db.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key = 'version_sort_mode'").Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return versionSortModes[0], nil
	}
	if err != nil {
		return "", err
	}
	return versionSortModeName(value), nil
}

func (s *Store) SetVersionSortMode(ctx context.Context, mode string) error {
	value := slices.Index(versionSortModes[:], mode)
	if value < 0 {
		return errors.New("无效的版本排序方式")
	}
	_, err := s.db.ExecContext(ctx, "INSERT INTO preferences (key, value) VALUES ('version_sort_mode', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", value)
	return err
}

func (s *Store) ReorderVersions(ctx context.Context, placements []VersionPlacement) (Workspace, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Workspace{}, err
	}
	defer tx.Rollback()

	existing, err := readRows(ctx, tx, scanVersion, versionSelect)
	if err != nil {
		return Workspace{}, err
	}
	if err := applyVersionPlacements(tx, existing, placements); err != nil {
		return Workspace{}, err
	}
	if err := tx.Commit(); err != nil {
		return Workspace{}, err
	}
	return s.Workspace(ctx)
}

func applyVersionPlacements(tx *sql.Tx, existing []Version, placements []VersionPlacement) error {
	if len(placements) != len(existing) {
		return errors.New("版本列表已变化，请重试")
	}
	byID := make(map[int64]Version, len(existing))
	for _, version := range existing {
		byID[version.ID] = version
	}
	seen := make(map[int64]struct{}, len(placements))
	order := map[string]int64{}
	for _, item := range placements {
		version, ok := byID[item.ID]
		if !ok {
			return errors.New("版本已不存在，请重试")
		}
		if _, dup := seen[item.ID]; dup {
			return errors.New("版本列表已变化，请重试")
		}
		seen[item.ID] = struct{}{}
		if err := validateVersionStateAndDates(item.State, version.StartDate, version.ReleaseDate); err != nil {
			return err
		}
		key := placementKey(item.State, version.Pinned)
		if _, err := tx.Exec("UPDATE versions SET state=?, sort_order=? WHERE id=?", item.State, order[key], item.ID); err != nil {
			return err
		}
		order[key]++
	}
	if len(seen) != len(existing) {
		return errors.New("版本列表已变化，请重试")
	}
	return nil
}

func placementKey(state string, pinned bool) string {
	if pinned {
		return state + "/pinned"
	}
	return state + "/open"
}

func (s *Store) PinVersion(ctx context.Context, id int64, pinned bool) (Workspace, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Workspace{}, err
	}
	defer tx.Rollback()

	version, err := scanVersion(tx.QueryRowContext(ctx, versionSelect+" WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return Workspace{}, errors.New("版本已不存在")
	}
	if err != nil {
		return Workspace{}, err
	}
	if version.Pinned != pinned {
		sortOrder, err := nextPinnedSortOrder(ctx, tx, version.State, pinned, id)
		if err != nil {
			return Workspace{}, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE versions SET pinned=?, sort_order=? WHERE id=?", pinned, sortOrder, id); err != nil {
			return Workspace{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return Workspace{}, err
	}
	return s.Workspace(ctx)
}

func nextPinnedSortOrder(ctx context.Context, db queryer, state string, pinned bool, excludeID int64) (int64, error) {
	var min sql.NullInt64
	err := db.QueryRowContext(ctx, "SELECT MIN(sort_order) FROM versions WHERE state=? AND pinned=? AND id<>?", state, pinned, excludeID).Scan(&min)
	if err != nil {
		return 0, err
	}
	if !min.Valid {
		return 0, nil
	}
	return min.Int64 - 1, nil
}

func readVersionSortMode(ctx context.Context, tx *sql.Tx) (string, error) {
	var value int
	err := tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key='version_sort_mode'").Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return versionSortModes[0], nil
	}
	if err != nil {
		return "", err
	}
	return versionSortModeName(value), nil
}
