package version

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
)

func NormalizeVersion(input *model.Version) error {
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	if input.Name == "" {
		return errors.New("请填写版本名称")
	}
	health, err := NormalizeHealth(input.Health)
	if err != nil {
		return err
	}
	input.Health = health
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

func NextSortOrder(ctx context.Context, db sqlite.Queryer, state string, excludeID int64) (int64, error) {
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

func SortMode(ctx context.Context, db *sql.DB) (string, error) {
	return workspace.ReadVersionSortMode(ctx, db)
}

func SetSortMode(ctx context.Context, db *sql.DB, mode string) error {
	value := slices.Index(workspace.VersionSortModes[:], mode)
	if value < 0 {
		return errors.New("无效的版本排序方式")
	}
	_, err := db.ExecContext(ctx, "INSERT INTO preferences (key, value) VALUES ('version_sort_mode', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", value)
	return err
}

func Reorder(ctx context.Context, db *sql.DB, placements []model.VersionPlacement) (model.Workspace, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	existing, err := sqlite.ReadRows(ctx, tx, workspace.ScanVersion, workspace.VersionSelect)
	if err != nil {
		return model.Workspace{}, err
	}
	if err := applyVersionPlacements(tx, existing, placements); err != nil {
		return model.Workspace{}, err
	}
	if err := tx.Commit(); err != nil {
		return model.Workspace{}, err
	}
	return workspace.ReadFromDB(ctx, db)
}

func applyVersionPlacements(tx *sql.Tx, existing []model.Version, placements []model.VersionPlacement) error {
	if len(placements) != len(existing) {
		return errors.New("版本列表已变化，请重试")
	}
	byID := make(map[int64]model.Version, len(existing))
	for _, v := range existing {
		byID[v.ID] = v
	}
	seen := make(map[int64]struct{}, len(placements))
	order := map[string]int64{}
	for _, item := range placements {
		v, ok := byID[item.ID]
		if !ok {
			return errors.New("版本已不存在，请重试")
		}
		if _, dup := seen[item.ID]; dup {
			return errors.New("版本列表已变化，请重试")
		}
		seen[item.ID] = struct{}{}
		if err := validateVersionStateAndDates(item.State, v.StartDate, v.ReleaseDate); err != nil {
			return err
		}
		key := placementKey(item.State, v.Pinned)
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

func Pin(ctx context.Context, db *sql.DB, id int64, pinned bool, expectedRevision int64) (model.Workspace, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	v, err := workspace.ScanVersion(tx.QueryRowContext(ctx, workspace.VersionSelect+" WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, errors.New("版本已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if v.State == "released" {
		return model.Workspace{}, errors.New("已发布版本请先重新打开")
	}
	if expectedRevision <= 0 || v.Revision != expectedRevision {
		return model.Workspace{}, errors.New("版本修订冲突，请刷新后核对")
	}
	if v.Pinned != pinned {
		sortOrder, err := nextPinnedSortOrder(ctx, tx, v.State, pinned, id)
		if err != nil {
			return model.Workspace{}, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE versions SET pinned=?, sort_order=? WHERE id=?", pinned, sortOrder, id); err != nil {
			return model.Workspace{}, err
		}
	}
	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	return data, tx.Commit()
}

func nextPinnedSortOrder(ctx context.Context, db sqlite.Queryer, state string, pinned bool, excludeID int64) (int64, error) {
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
