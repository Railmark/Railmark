package workflow

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"railmark/internal/automation/evidence"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
)

type cloudAuthMock struct {
	mu sync.Mutex

	server     *httptest.Server
	tokenUser  map[string]string
	members    map[int64]map[string]bool
	actors     map[int64][]map[string]any
	reqs       map[int64]map[string]any
	children   map[int64][]evidence.ChildRequirement
	versions   map[int64]map[string]any
	deliveries map[string]map[string]any
	handoffs   map[int64][]cloud.HandoffRow
	leases     map[string]map[string]any
}

func makeTestJWT(role string) string {
	h := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	p := base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf(`{"role":%q}`, role)))
	return h + "." + p + ".sig"
}

func newCloudAuthMock(t *testing.T, teamID, reqID, projectID int64, group, branch, title, scope, impl, acc string, children []evidence.ChildRequirement, questions []cloud.HandoffQuestion) *cloudAuthMock {
	t.Helper()
	m := &cloudAuthMock{
		tokenUser: map[string]string{"tok-u1": "u1", "tok-u2": "u2"},
		members:   map[int64]map[string]bool{teamID: {"u1": true, "u2": true}},
		actors: map[int64][]map[string]any{
			teamID: {
				{"id": int64(1), "user_id": "u1", "kind": "human", "enabled": true},
				{"id": int64(2), "user_id": "u2", "kind": "human", "enabled": true},
			},
		},
		reqs: map[int64]map[string]any{
			reqID: {
				"id": reqID, "parent_id": nil, "version_id": int64(5), "state": "todo",
				"title": title, "scope": scope, "implementation": impl, "acceptance": acc,
			},
		},
		children: map[int64][]evidence.ChildRequirement{reqID: children},
		versions: map[int64]map[string]any{5: {"state": "open"}},
		deliveries: map[string]map[string]any{
			fmt.Sprintf("%d:%d:%d:%s", teamID, reqID, projectID, group): {
				"project_id": projectID, "group_name": group, "branch": branch,
			},
		},
		handoffs: map[int64][]cloud.HandoffRow{},
		leases: map[string]map[string]any{
			fmt.Sprintf("%d:req:%d", teamID, reqID): {
				"id": mockLeaseID, "token": mockToken, "user": "u1", "expires_at": time.Now().Add(10 * time.Minute).UTC().Format(time.RFC3339Nano),
			},
		},
	}
	src := cloud.NormalizeSource(cloud.Source{Title: title, Scope: scope, Implementation: impl, Acceptance: acc, Children: children})
	m.setHandoff(reqID, 1, 2, 1, src, questions, "confirmed")
	m.server = httptest.NewServer(http.HandlerFunc(m.serve))
	t.Cleanup(m.server.Close)
	t.Setenv("RAILMARK_SUPABASE_URL", m.server.URL)
	t.Setenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", makeTestJWT("anon"))
	return m
}

func (m *cloudAuthMock) setHandoff(reqID, rev, prodID, engID int64, src cloud.Source, qs []cloud.HandoffQuestion, status string) {
	srcRaw, _ := json.Marshal(src)
	submitQs := make([]cloud.HandoffQuestion, len(qs))
	for i, q := range qs {
		submitQs[i] = q
		submitQs[i].Answer = ""
		submitQs[i].AnswerState = "empty"
		submitQs[i].AnswerActorID = 0
		submitQs[i].NeedsRevision = false
	}
	subBody, _ := json.Marshal(cloud.HandoffBody{
		RequirementID: reqID, ActorID: engID, ProductActorID: prodID, EngineerID: engID,
		Revision: rev, Action: "submit", Status: "product", Local: false,
		Snapshot: string(srcRaw), CreatedAt: time.Now().UTC().Format(time.RFC3339), Questions: submitQs,
	})
	confBody, _ := json.Marshal(cloud.HandoffBody{
		RequirementID: reqID, ActorID: prodID, ProductActorID: prodID, EngineerID: engID,
		Revision: rev, Action: "confirm", Status: status, Local: false,
		Snapshot: string(srcRaw), CreatedAt: time.Now().UTC().Format(time.RFC3339), Questions: qs,
	})
	m.handoffs[reqID] = []cloud.HandoffRow{
		{ID: 100 + rev*10 + 2, Source: srcRaw, Body: confBody},
		{ID: 100 + rev*10 + 1, Source: srcRaw, Body: subBody},
	}
}

func (m *cloudAuthMock) scope(profile string, teamID, gen int64, userID string) string {
	b, _ := json.Marshal([]any{profile, fmt.Sprintf("%s:%s:%d", m.server.URL, userID, teamID), gen})
	return string(b)
}

func (m *cloudAuthMock) bindSession(t *testing.T, a *Automation, g *git.GitOps, scope string, teamID int64, token string, bindings []git.GitBinding) {
	t.Helper()
	checked(t, g.ConfigureGit(scope, 1, true, bindings))
	checked(t, a.ConfigureCloudSession(CloudSessionRequest{
		GitScope: scope, CloudTeamID: teamID, Endpoint: m.server.URL,
		PublishableKey: makeTestJWT("anon"), AccessToken: token,
	}))
}

func (m *cloudAuthMock) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Date", time.Now().UTC().Format(http.TimeFormat))
	tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	m.mu.Lock()
	uid, ok := m.tokenUser[tok]
	m.mu.Unlock()
	if !ok {
		http.Error(w, `{"message":"invalid token"}`, http.StatusUnauthorized)
		return
	}
	if r.URL.Path == "/auth/v1/user" {
		_ = json.NewEncoder(w).Encode(map[string]any{"id": uid})
		return
	}
	q := r.URL.Query()
	parseEq := func(name string) int64 {
		var v int64
		_, _ = fmt.Sscanf(strings.TrimPrefix(q.Get(name), "eq."), "%d", &v)
		return v
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	switch r.URL.Path {
	case "/rest/v1/team_members":
		tid := parseEq("team_id")
		u := strings.TrimPrefix(q.Get("user_id"), "eq.")
		if m.members[tid][u] {
			_ = json.NewEncoder(w).Encode([]map[string]any{{"role": "member"}})
		} else {
			_ = json.NewEncoder(w).Encode([]map[string]any{})
		}
	case "/rest/v1/team_actors":
		tid := parseEq("team_id")
		u := strings.TrimPrefix(q.Get("user_id"), "eq.")
		out := []map[string]any{}
		for _, a := range m.actors[tid] {
			if a["enabled"] != true || (u != "" && a["user_id"] != u) {
				continue
			}
			out = append(out, a)
		}
		_ = json.NewEncoder(w).Encode(out)
	case "/rest/v1/requirements":
		if strings.HasPrefix(q.Get("parent_id"), "eq.") {
			out := m.children[parseEq("parent_id")]
			if out == nil {
				out = []evidence.ChildRequirement{}
			}
			_ = json.NewEncoder(w).Encode(out)
			return
		}
		if row, exists := m.reqs[parseEq("id")]; exists {
			_ = json.NewEncoder(w).Encode([]map[string]any{row})
		} else {
			_ = json.NewEncoder(w).Encode([]map[string]any{})
		}
	case "/rest/v1/versions":
		if row, exists := m.versions[parseEq("id")]; exists {
			_ = json.NewEncoder(w).Encode([]map[string]any{row})
		} else {
			_ = json.NewEncoder(w).Encode([]map[string]any{})
		}
	case "/rest/v1/deliveries":
		prefix := fmt.Sprintf("%d:%d:", parseEq("team_id"), parseEq("requirement_id"))
		rows := []map[string]any{}
		for key, row := range m.deliveries {
			if strings.HasPrefix(key, prefix) {
				rows = append(rows, row)
			}
		}
		_ = json.NewEncoder(w).Encode(rows)
	case "/rest/v1/handoff_events":
		rows := []cloud.HandoffRow{}
		for _, row := range m.handoffs[parseEq("requirement_id")] {
			if row.ID == parseEq("id") || (q.Get("body->>action") == "eq.submit" && strings.HasPrefix(q.Get("id"), "lt.") && row.ID%10 == 1) {
				rows = append(rows, row)
			}
		}
		_ = json.NewEncoder(w).Encode(rows)
	case "/rest/v1/workflow_leases":
		http.Error(w, "permission denied", http.StatusForbidden)
	case "/rest/v1/rpc/workflow_execution_authorize":
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		tid := int64(body["p_team_id"].(float64))
		rid := int64(body["p_requirement_id"].(float64))
		action, _ := body["p_action"].(string)
		if !m.members[tid][uid] {
			_ = json.NewEncoder(w).Encode(map[string]any{"authorized": false, "errorCode": "TEAM_ACCESS_REVOKED", "message": "非团队成员或权限已撤销"})
			return
		}
		var actorID int64
		for _, a := range m.actors[tid] {
			if a["enabled"] == true && a["user_id"] == uid {
				actorID = a["id"].(int64)
			}
		}
		if actorID == 0 {
			_ = json.NewEncoder(w).Encode(map[string]any{"authorized": false, "errorCode": "TEAM_ACCESS_REVOKED", "message": "成员已停用"})
			return
		}
		row := m.reqs[rid]
		if row == nil || row["state"] == "canceled" {
			_ = json.NewEncoder(w).Encode(map[string]any{"authorized": false, "errorCode": "REQUIREMENT_CANCELED", "message": "需求已取消"})
			return
		}
		if vid, ok := row["version_id"].(int64); ok && m.versions[vid]["state"] == "released" {
			_ = json.NewEncoder(w).Encode(map[string]any{"authorized": false, "errorCode": "VERSION_RELEASED", "message": "版本已发布"})
			return
		}
		if pid, ok := body["p_project_id"].(float64); ok && pid > 0 {
			dk := fmt.Sprintf("%d:%d:%d:%v", tid, rid, int64(pid), body["p_group"])
			del := m.deliveries[dk]
			if del == nil || del["branch"] != body["p_branch"] {
				_ = json.NewEncoder(w).Encode(map[string]any{"authorized": false, "errorCode": "DELIVERY_TARGET_MISMATCH", "message": "交付目标不一致"})
				return
			}
		}
		m.grant(w, body, tid, rid, uid, actorID, action)
	default:
		http.NotFound(w, r)
	}
}
