package railmark

import (
	"context"
	"database/sql"
	"errors"
)

var versionHealthLabels = map[string]string{
	"on_track": "正常",
	"at_risk":  "有风险",
	"off_track": "延期",
}

func migrateVersionHealth(tx *sql.Tx) error {
	return addVersionColumnOnly(tx, "health", "TEXT NOT NULL DEFAULT 'on_track' CHECK (health IN ('on_track', 'at_risk', 'off_track'))")
}

func normalizeVersionHealth(health string) (string, error) {
	if health == "" {
		return "on_track", nil
	}
	if versionHealthLabels[health] == "" {
		return "", errors.New("请选择有效的版本健康度")
	}
	return health, nil
}

func (s *Store) UpdateVersionHealth(ctx context.Context, id int64, health string) (Workspace, error) {
	health, err := normalizeVersionHealth(health)
	if err != nil {
		return Workspace{}, err
	}
	result, err := s.db.ExecContext(ctx, "UPDATE versions SET health=? WHERE id=?", health, id)
	if err != nil {
		return Workspace{}, err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return Workspace{}, errors.New("版本已不存在")
	}
	return s.Workspace(ctx)
}
