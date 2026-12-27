package railmark

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

func TestCollabLedger(t *testing.T) {
	ctx := t.Context()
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
	const token = "1234567890abcdef1234567890abcdef"
	command := func(store *Store, action string, revision int64, token, snapshot string) (string, error) {
		var raw json.RawMessage
		if snapshot != "" {
			raw = json.RawMessage(snapshot)
		}
		req, err := json.Marshal(collabAction{Action: action, ID: "s", Revision: revision, Token: token, Owner: "小林", Snapshot: raw})
		if err != nil {
			t.Fatal(err)
		}
		return store.CollabLedger(ctx, string(req))
	}
	const base = `{"id":"s","requirementId":1,"name":"协作","stageIndex":0,"stages":[{"title":"分析","actorId":2},{"title":"研发","actorId":3}],"docs":[],"messages":[],"comments":[]}`
	if _, err := command(first, "save", 0, "", base); err != nil {
		t.Fatal(err)
	}
	if _, err := command(first, "acquire", 1, token, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := command(second, "acquire", 1, "other", ""); err == nil || !strings.Contains(err.Error(), "小林") {
		t.Fatal(err)
	}
	if value, err := command(second, "list", 0, "", ""); err != nil || strings.Contains(value, token) || !strings.Contains(value, `"owner":"小林"`) {
		t.Fatal(value, err)
	}
	const update = `{"id":"s","requirementId":1,"name":"协作","stageIndex":0,"stages":[{"title":"分析","actorId":2},{"title":"研发","actorId":3}],"messages":[{"type":"summary","text":"完成"}],"docs":[{"id":"doc","version":1,"kind":"requirement","actorId":2}],"comments":[{"text":"补充"}]}`
	if _, err := command(first, "save", 1, token, update); err != nil {
		t.Fatal(err)
	}
	if _, err := command(first, "save", 2, token, base); err == nil {
		t.Fatal("history overwritten")
	}
	if _, err := command(first, "release", 0, token, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := command(second, "save", 1, "", update); err == nil {
		t.Fatal("stale revision")
	}
	if value, err := command(second, "list", 0, "", ""); err != nil || !strings.Contains(value, `"revision":2`) || !strings.Contains(value, "补充") {
		t.Fatal(value, err)
	}
	var events int
	if err := second.db.QueryRow("SELECT count(*) FROM collab_milestones").Scan(&events); err != nil || events != 3 {
		t.Fatal(events, err)
	}
	if _, err := command(second, "acquire", 2, token, ""); err != nil {
		t.Fatal(err)
	}
	const gate = `{"id":"s","requirementId":1,"name":"协作","stageIndex":1,"stages":[{"title":"分析","actorId":2},{"title":"研发","actorId":3}],"gate":{"id":"g"},"messages":[{"type":"summary","text":"完成"}],"docs":[{"id":"doc","version":1,"kind":"requirement","actorId":2}],"comments":[{"text":"补充"}]}`
	if _, err := command(second, "save", 2, token, gate); err != nil {
		t.Fatal(err)
	}
	patch := strings.Replace(gate, `{"type":"summary","text":"完成"}`, `{"type":"summary","text":"完成"},{"type":"summary","stageIndex":0,"actorId":2,"docId":"doc2"}`, 1)
	patch = strings.Replace(patch, `"actorId":2}],"comments"`, `"actorId":2},{"id":"doc2","version":2,"kind":"requirement","actorId":2}],"comments"`, 1)
	if _, err := command(second, "save", 3, token, strings.Replace(patch, `"stageIndex":1`, `"stageIndex":0`, 1)); err == nil {
		t.Fatal("gate moved")
	}
	if _, err := command(second, "save", 3, token, strings.Replace(patch, `"id":"doc2","version":2,"kind":"requirement","actorId":2`, `"id":"doc2","version":2,"kind":"requirement","actorId":4`, 1)); err == nil {
		t.Fatal("author spoofed")
	}
	if _, err := command(second, "save", 3, token, patch); err != nil {
		t.Fatal(err)
	}
	if _, err := second.db.Exec("UPDATE collab_sessions SET expires_at=0"); err != nil {
		t.Fatal(err)
	}
	if _, err := command(second, "renew", 0, token, ""); err == nil {
		t.Fatal("expired lease revived")
	}
}

func TestCollabFlowApproval(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "flow.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	const base = `{"id":"s","requirementId":1,"creatorActorId":1,"workflowSnapshot":{"version":"v1"},
		"stageIndex":0,"stages":[{"id":"a","actorId":2,"approverId":3},{"id":"b","actorId":4}],
		"status":"running","messages":[],"docs":[]}`
	wait := strings.Replace(base, `"status":"running","messages":[]`,
		`"status":"blocked","gate":{"approval":true,"kind":"question","id":"g","ownerActorId":3},
		"messages":[{"type":"summary","actorId":2},{"type":"question","actorId":2,"id":"g"}]`, 1)
	if err := checkCollabRevision(ctx, tx, base, wait); err != nil {
		t.Fatal(err)
	}
	approved := strings.Replace(base, `"messages":[]`,
		`"messages":[{"type":"summary","actorId":2},{"type":"question","actorId":2,"id":"g"},
		{"type":"human","actorId":3,"stageIndex":0,"approvedNodeId":"a"}]`, 1)
	approved = strings.Replace(approved, `"stageIndex":0`, `"stageIndex":1`, 1)
	if err := checkCollabRevision(ctx, tx, wait, approved); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{
		strings.Replace(approved, `"creatorActorId":1`, `"creatorActorId":2`, 1),
		strings.Replace(approved, `"version":"v1"`, `"version":"v2"`, 1),
		strings.Replace(approved, `"approvedNodeId":"a"`, `"approvedNodeId":"b"`, 1),
		strings.Replace(approved, `"actorId":3`, `"actorId":2`, 1),
	} {
		if err := checkCollabRevision(ctx, tx, wait, invalid); err == nil {
			t.Fatal("invalid flow accepted", invalid)
		}
	}
}

func TestCollabAcceptanceBasis(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "basis.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if _, err := s.db.Exec("INSERT INTO requirements(id,title,state,updated_at) VALUES(1,'协作','todo','2026-12-26')"); err != nil {
		t.Fatal(err)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	const base = `{"requirementId":1,"status":"blocked","stageIndex":1,"stages":[{"slot":"tester"},{"slot":"review"}],
	"docs":[{"id":"d2","kind":"requirement"},{"kind":"report","requirementDocId":"d1","requirementRevision":1}]}`
	accept := func(before string) error {
		return checkCollabRevision(ctx, tx, before, strings.Replace(before, "blocked", "completed", 1))
	}
	if accept(base) == nil {
		t.Fatal("accepted an obsolete report")
	}
	current := strings.Replace(base, "d1", "d2", 1)
	if accept(strings.Replace(current, `"kind":"report"`, `"kind":"report","retestRequired":true`, 1)) == nil {
		t.Fatal("report requiring a retest accepted")
	}
	if err := accept(current); err != nil {
		t.Fatal(err)
	}
	bound := strings.Replace(current, `"kind":"requirement"`, fmt.Sprintf(`"kind":"requirement","sourceAcceptanceHash":"%x"`, sha256.Sum256(nil)), 1)
	if err := accept(bound); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.ExecContext(ctx, "UPDATE requirements SET revision=2,acceptance='新增' WHERE id=1"); err != nil {
		t.Fatal(err)
	}
	if accept(strings.Replace(bound, `"requirementRevision":1`, `"requirementRevision":2`, 1)) == nil {
		t.Fatal("report refreshed without updating the source acceptance conditions")
	}
	if accept(current) == nil {
		t.Fatal("accepted a prior requirement revision")
	}
}

func TestCollabRevisedReview(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "review.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	const common = `{"stages":[{"slot":"clarifier","actorId":2},{"slot":"spec_reviewer","actorId":3},{"slot":"freeze","actorId":1}],`
	old := common + `"stageIndex":2,"gate":{"ownerActorId":1},"docs":[{"id":"a","version":1,"kind":"requirement","actorId":2}],"messages":[]}`
	next := common + `"stageIndex":1,"status":"running","docs":[{"id":"a","version":1,"kind":"requirement","actorId":2},{"id":"b","kind":"requirement","version":2,"actorId":2}],
        "messages":[{"stageIndex":0,"actorId":2,"type":"summary","docId":"b","commentIndex":0},{"stageIndex":2,"type":"human","actorId":1,"returnTo":1}]}`
	if err := checkCollabRevision(ctx, tx, old, next); err != nil {
		t.Fatal(err)
	}
	forward := strings.Replace(next, `"stageIndex":1`, `"stageIndex":2`, 1)
	if checkCollabRevision(ctx, tx, next, forward) == nil {
		t.Fatal("review bypassed")
	}
	forward = strings.TrimSuffix(forward, "]}") + `,{"type":"summary","actorId":3,"stageIndex":1,"reviewedDocId":"b"}]}`
	if err := checkCollabRevision(ctx, tx, next, forward); err != nil {
		t.Fatal(err)
	}
}

func TestCollabVerificationDecision(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "verification.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO requirements(id,title,state,updated_at) VALUES(1,'协作','todo','2026-12-26');
		INSERT INTO projects(id,name) VALUES(1,'API');
		INSERT INTO directories(id,project_id,path) VALUES(1,1,'/tmp/api');
		INSERT INTO deliveries(requirement_id,directory_id,group_name,state,branch)
		VALUES(1,1,'backend','todo','api'),(1,1,'frontend','todo','web')`); err != nil {
		t.Fatal(err)
	}
	const base = `{"requirementId":1,"stages":[{"slot":"coder","actorId":1},{"slot":"tester","actorId":2},
		{"slot":"custom","actorId":4},{"slot":"review","actorId":3}],"stageIndex":1,"status":"blocked",
		"gate":{"kind":"question","verification":"manual","ownerActorId":3},
		"docs":[{"id":"r","kind":"report","actorId":2,"requirementRevision":1}],
		"messages":[{"type":"failed","docId":"r"},{"type":"question"}]}`
	const evidence = `人工核验依据（未计入自动实测）\n[1] API\n[2] Web`
	unlock := func(before, stage, note string) string {
		after := strings.Replace(before, `"status":"blocked"`, `"status":"running"`, 1)
		after = strings.Replace(after, `"stageIndex":1`, `"stageIndex":`+stage, 1)
		after = strings.Replace(after, `"gate":{"kind":"question","verification":"manual","ownerActorId":3},`, "", 1)
		after = strings.Replace(after, `"gate":{"kind":"question","verification":"failed","ownerActorId":3},`, "", 1)
		if note != "" {
			after = strings.Replace(after, `{"type":"question"}`, `{"type":"question"},`+note, 1)
		}
		return after
	}
	human := func(text string) string {
		return `{"type":"human","actorId":3,"stageIndex":1,"text":"` + text + `"}`
	}
	check := func(before, after string, valid bool) {
		t.Helper()
		if err := checkCollabRevision(ctx, tx, before, after); (err == nil) != valid {
			t.Fatalf("expected valid=%t, got %v for %s", valid, err, after)
		}
	}
	clarify := strings.Replace(base, "coder", "clarifier", 1)
	check(clarify, unlock(clarify, "0", `{"type":"human","stageIndex":1,"actorId":3,"returnTo":0,"text":"重新澄清"}`), true)
	check(base, unlock(base, "2", human(evidence)), true)
	check(base, unlock(base, "3", human(evidence)), false)
	check(base, unlock(base, "2", strings.Replace(human(evidence), `"actorId":3`, `"actorId":4`, 1)), false)
	for _, bad := range []string{"[1] API", `人工核验依据（未计入自动实测）\n[1] API`,
		strings.Replace(evidence, "[2]", "[1]", 1), strings.Replace(evidence, "Web", " ", 1),
		strings.Replace(evidence, "[1]", "[2]", 1)} {
		check(base, unlock(base, "2", human(bad)), false)
	}
	for _, before := range []string{base, strings.Replace(base, "manual", "failed", 1)} {
		check(before, unlock(before, "1", ""), false)
		check(before, unlock(before, "2", ""), false)
		check(before, strings.Replace(before, "question", "acceptance", 1), false)
		retry := unlock(before, "1", human("重新运行验证"))
		check(before, retry, true)
		next := strings.Replace(retry, `"stageIndex":1`, `"stageIndex":2`, 1)
		check(retry, next, false)
		next = strings.Replace(next, `"requirementRevision":1}`, `"requirementRevision":1},{"id":"r2","kind":"report","actorId":2,"requirementRevision":1}`, 1)
		next = strings.TrimSuffix(next, `]}`) + `,{"type":"summary","stageIndex":1,"actorId":2,"docId":"r2"}]}`
		check(retry, next, true)
		check(before, unlock(before, "0", `{"type":"human","stageIndex":1,"actorId":3,"returnTo":0,"text":"请修复"}`), true)
	}
	failed := strings.Replace(base, "manual", "failed", 1)
	check(failed, unlock(failed, "2", human(evidence)), false)
	stale := strings.Replace(base, `"requirementRevision":1`, `"requirementRevision":2`, 1)
	check(stale, unlock(stale, "2", human(evidence)), false)
}
