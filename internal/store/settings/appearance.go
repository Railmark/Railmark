package settings

import (
	"context"
	"database/sql"
	"errors"
	"slices"

	"railmark/lib/i18n"
)

// The position of each mode is its value in the preferences table.
var appearanceModes = [...]string{"system", "light", "dark"}
var appIconModes = [...]string{"dark", "light", "system"}

func Appearance(ctx context.Context, db *sql.DB) (string, error) {
	var value int
	err := db.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key = 'appearance'").Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return appearanceModes[0], nil
	}
	if err != nil {
		return "", err
	}
	if value < 0 || value >= len(appearanceModes) {
		return appearanceModes[0], nil
	}
	return appearanceModes[value], nil
}

func SetAppearance(ctx context.Context, db *sql.DB, mode string) error {
	value := slices.Index(appearanceModes[:], mode)
	if value < 0 {
		return i18n.New("无效的外观选项")
	}
	_, err := db.ExecContext(ctx, "INSERT INTO preferences (key, value) VALUES ('appearance', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", value)
	return err
}

func AppIcon(ctx context.Context, db *sql.DB) (string, error) {
	var value int
	err := db.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key = 'app_icon'").Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return appIconModes[0], nil
	}
	if err != nil {
		return "", err
	}
	if value < 0 || value >= len(appIconModes) {
		return appIconModes[0], nil
	}
	return appIconModes[value], nil
}

func SetAppIcon(ctx context.Context, db *sql.DB, mode string) error {
	value := slices.Index(appIconModes[:], mode)
	if value < 0 {
		return i18n.New("无效的应用图标选项")
	}
	_, err := db.ExecContext(ctx, "INSERT INTO preferences (key, value) VALUES ('app_icon', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", value)
	return err
}
