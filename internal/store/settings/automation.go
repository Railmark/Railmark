package settings

import (
	"context"
	"database/sql"
	"errors"
	"slices"

	"railmark/lib/i18n"
)

// Indices are stored in preferences. The first entry is the default.
var automationProviders = [...]string{"codex", "claude"}

func AutomationProvider(ctx context.Context, db *sql.DB) (string, error) {
	var value int
	err := db.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key = 'automation_provider'").Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return automationProviders[0], nil
	}
	if err != nil {
		return "", err
	}
	if value < 0 || value >= len(automationProviders) {
		return automationProviders[0], nil
	}
	return automationProviders[value], nil
}

func SetAutomationProvider(ctx context.Context, db *sql.DB, provider string) error {
	value := slices.Index(automationProviders[:], provider)
	if value < 0 {
		return i18n.New("无效的 AI 工具")
	}
	_, err := db.ExecContext(ctx, "INSERT INTO preferences (key, value) VALUES ('automation_provider', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", value)
	return err
}
