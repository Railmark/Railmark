package desktoptest

import (
	"encoding/json"
	"fmt"
	"testing"

	"railmark/internal/spaces"
)

type ProfileStarter interface {
	StartProfile(action, input string) (string, error)
}

func Start(t *testing.T, d ProfileStarter, ids ...int64) {
	t.Helper()
	StartWithActors(t, d, []json.RawMessage{}, ids...)
}

func StartWithActors(t *testing.T, d ProfileStarter, actors []json.RawMessage, ids ...int64) {
	t.Helper()
	teams := []spaces.Team{{ID: 1, Name: "个人空间", Role: "owner", Source: "local"}}
	for _, id := range ids {
		if id != 1 {
			teams = append(teams, spaces.Team{ID: id, Name: fmt.Sprint(id), Role: "owner", Source: "local"})
		}
	}
	items := []json.RawMessage{}
	raw, err := json.Marshal(spaces.Snapshot{Active: 1, Next: 120, Teams: teams, Actors: actors, Squads: items, Invites: items, Workflows: items})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.StartProfile("create", string(raw)); err != nil {
		t.Fatal(err)
	}
}
