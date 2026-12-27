package railmark

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

func TestCollabActiveSession(t *testing.T) {
	path := filepath.Join(t.TempDir(), "collab.db")
	open := func() *Store {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { store.Close() })
		return store
	}
	first, second := open(), open()
	if _, err := first.db.Exec("INSERT INTO requirements(id,title,state,updated_at) VALUES(1,'协作','todo','2026-12-26')"); err != nil {
		t.Fatal(err)
	}
	save := func(store *Store, id string, workflow, revision int64, status string) error {
		body := fmt.Sprintf(`{"id":%q,"requirementId":1,"workflowId":%d,"name":"协作","stageIndex":0,"status":%q,
			"stages":[{"title":"分析","actorId":2}],"docs":[],"messages":[],"comments":[]}`, id, workflow, status)
		request, _ := json.Marshal(collabAction{Action: "save", ID: id, Revision: revision, Snapshot: json.RawMessage(body)})
		_, err := store.CollabLedger(t.Context(), string(request))
		return err
	}
	results := make(chan error, 2)
	go func() { results <- save(first, "a", 1, 0, "running") }()
	go func() { results <- save(second, "b", 1, 0, "running") }()
	var successes int
	for range 2 {
		if err := <-results; err == nil {
			successes++
		} else if !strings.Contains(err.Error(), "[COLLAB_ACTIVE]") {
			t.Fatal(err)
		}
	}
	if successes != 1 {
		t.Fatal(successes)
	}
	var id string
	if err := first.db.QueryRow("SELECT id FROM collab_sessions").Scan(&id); err != nil {
		t.Fatal(err)
	}
	for i, status := range []string{"failed", "blocked", "completed"} {
		if err := save(first, id, 1, int64(i+1), status); err != nil {
			t.Fatal(err)
		}
		if status != "completed" {
			if err := save(second, "next", 1, 0, "running"); err == nil || !strings.Contains(err.Error(), "[COLLAB_ACTIVE]") {
				t.Fatal(err)
			}
		}
	}
	if err := save(second, "next", 1, 0, "running"); err != nil {
		t.Fatal(err)
	}
	if err := save(second, "different", 2, 0, "running"); err != nil {
		t.Fatal(err)
	}
	if err := save(first, id, 1, 4, "running"); err == nil || !strings.Contains(err.Error(), "[COLLAB_ACTIVE]") {
		t.Fatal(err)
	}
}
