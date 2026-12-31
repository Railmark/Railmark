package capabilities

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	cap "railmark/internal/automation/capability"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/desktoptest"
)

// The HTTP contract uses only fixtures. Never point this test at a tenant.
func TestCapabilityCloudLeaseAndRevocation(t *testing.T) {
	var expired, disabled, transferred atomic.Bool
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodGet || (r.URL.Path != "/auth/v1/user" && r.URL.Query().Get("team_id") != "eq.10") {
			w.WriteHeader(400)
			return
		}
		switch r.URL.Path {
		case "/auth/v1/user":
			fmt.Fprint(w, `{"id":"operator"}`)
		case "/rest/v1/collab_sessions":
			if r.URL.Query().Get("id") != "eq.s" {
				w.WriteHeader(400)
				return
			}
			now := time.Now().Add(time.Minute)
			if expired.Load() {
				now = time.Now().Add(-time.Minute)
			}
			actor := 2
			if transferred.Load() {
				actor = 5
			}
			fmt.Fprintf(w, `[{"lease_actor":1,"lease_expires":"%s","snapshot":{
   "id":"s","runId":"r","status":"running","requirementId":4,"stageIndex":0,"workflowSnapshot":{"version":"v1","cloud":true},
   "stages":[{"id":"stage","actorId":%d,"nodePolicy":{"capabilityActorId":2,"capabilities":[{"capability":"db.read","target":"orders","required":true}]}}],
   "messages":[{"type":"plan","stageIndex":0,"actorId":2}]}}]`, now.UTC().Format(time.RFC3339), actor)
		case "/rest/v1/team_actors":
			if r.URL.Query().Get("id") != "in.(1,2)" {
				w.WriteHeader(400)
				return
			}
			fmt.Fprintf(w, `[{"id":1,"kind":"human","user_id":"operator","enabled":true},
   {"id":2,"kind":"bot","bot_engine":"codex","enabled":%t,"bot_config":{"capabilities":[{"capability":"db.read","target":"orders"}]}}]`, !disabled.Load())
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer api.Close()
	scope, _ := json.Marshal([]any{"local", api.URL + ":operator:10", 1})
	a := New(&desktop.Desk{}, nil)
	a.desk.Spaces.Cloud.Replace(cloud.SessionRequest{GitScope: string(scope), CloudTeamID: 10, Endpoint: api.URL, PublishableKey: "fixture", AccessToken: "fixture"})
	plan := cap.Plan{Identity: cap.Identity{SessionID: "s", RunID: "r", StageID: "stage", ActorID: "2", Engine: "codex", RequirementID: 4},
		Node: []cap.Choice{{Capability: "db.read", Target: "orders", Required: true}}}
	check := func() error { return a.checkCloudCapability(t.Context(), string(scope), plan) }
	desktoptest.Check(t, check())
	for _, flag := range []*atomic.Bool{&expired, &disabled, &transferred} {
		flag.Store(true)
		if check() == nil {
			t.Fatal("invalid lease or actor authorized")
		}
		flag.Store(false)
		desktoptest.Check(t, check())
	}
	plan.Node[0].Target = "elsewhere"
	if check() == nil {
		t.Fatal("grant outside the frozen scope")
	}
}
