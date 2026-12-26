package bot

import (
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"

	"railmark/internal/automation/cli"
)

func detectPiRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("pi", home)
	info := BotRunnerInfo{ID: "pi", Available: bin != "", BinaryPath: bin, CanAssist: bin != ""}
	if home == "" {
		return info
	}
	dir := filepath.Join(home, ".pi", "agent")
	var settings struct {
		DefaultProvider string
		DefaultModel    string
		EnabledModels   []string
	}
	var models struct {
		Providers map[string]struct{ Models []struct{ ID string } }
	}
	raw, _ := readBoundedFile(filepath.Join(dir, "settings.json"), maxRunnerConfigBytes)
	_ = json.Unmarshal(raw, &settings)
	raw, _ = readBoundedFile(filepath.Join(dir, "models.json"), maxRunnerConfigBytes)
	_ = json.Unmarshal(raw, &models)
	add := func(id string) {
		provider, model, ok := strings.Cut(id, "/")
		if ok && validModelName(provider) != "" && validModelName(model) != "" && validModelName(id) != "" && !slices.Contains(info.DetectedModels, id) {
			info.DetectedModels = append(info.DetectedModels, id)
		}
	}
	id := settings.DefaultModel
	if settings.DefaultProvider != "" && !strings.HasPrefix(id, settings.DefaultProvider+"/") {
		id = settings.DefaultProvider + "/" + id
	}
	add(id)
	info.DetectedModel = validModelName(id)
	for _, enabled := range settings.EnabledModels {
		add(enabled)
	}
	for provider, config := range models.Providers {
		for _, model := range config.Models {
			add(provider + "/" + model.ID)
		}
	}
	slices.Sort(info.DetectedModels)
	return info
}
