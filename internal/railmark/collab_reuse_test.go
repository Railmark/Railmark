package railmark

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestCollabHumanOutput(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "human.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "INSERT INTO requirements(id,title,state,updated_at,revision) VALUES(1,'协作','todo','2026-12-26',3)"); err != nil {
		t.Fatal(err)
	}
	const start = `{"workflowSnapshot":{"version":"v"},"stageIndex":0,"status":"blocked","requirementId":1,
		"stages":[{"id":"sre","slot":"sre","actorId":1,"inputs":[],"approverId":5},
			{"id":"next","slot":"custom","actorId":2,"inputs":["sre"]}],
		"gate":{"id":"q","kind":"question","ownerActorId":1},"docs":[],
		"messages":[{"id":"q","stageIndex":0,"actorId":1,"type":"question","text":"结论"}`
	const result = `,{"id":"r","stageIndex":0,"actorId":1,"type":"human","text":"降低重试次数","inputRevision":3}`
	wait := strings.Replace(start, `"id":"q","kind":"question","ownerActorId":1`,
		`"id":"a","kind":"question","ownerActorId":5,"approval":true`, 1) +
		result + `,{"id":"a","stageIndex":0,"actorId":1,"type":"question","text":"请审批"}]}`
	next := strings.Replace(start, `"gate":{"id":"q","kind":"question","ownerActorId":1},`, "", 1)
	next = strings.Replace(next, `"stageIndex":0,"status":"blocked"`, `"stageIndex":1,"status":"running"`, 1) + result + `]}`
	if err := checkCollabRevision(ctx, tx, start+`]}`, wait); err != nil {
		t.Fatal(err)
	}
	if err := checkCollabRevision(ctx, tx, start+`]}`, next); err == nil {
		t.Fatal("approval skipped")
	}
	withoutApproval := func(s string) string { return strings.Replace(s, `,"approverId":5`, "", 1) }
	if err := checkCollabRevision(ctx, tx, withoutApproval(start+`]}`), withoutApproval(next)); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{
		strings.Replace(wait, `"inputRevision":3`, `"inputRevision":2`, 1),
		strings.Replace(wait, `"actorId":1,"type":"human"`, `"actorId":5,"type":"human"`, 1),
		strings.Replace(wait, `"inputRevision":3`, `"inputRevision":3,"transferTo":5`, 1),
	} {
		if err := checkCollabRevision(ctx, tx, start+`]}`, invalid); err == nil {
			t.Fatal("invalid human output", invalid)
		}
	}
}

func TestCollabReuseApprovedBranch(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "reuse.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	const state = `{"workflowSnapshot":{"version":"v"},"stageIndex":1,"status":"running","requirementId":1,
		"stages":[{"id":"left","slot":"custom","actorId":1,"inputs":[]},
			{"id":"right","slot":"custom","actorId":2,"inputs":[],"approverId":4},
			{"id":"join","slot":"custom","actorId":3,"inputs":["left","right"]}],
		"docs":[],"messages":[{"stageIndex":1,"actorId":2,"type":"summary","text":"完成"},
			{"stageIndex":1,"actorId":2,"type":"question","text":"审批"},
			{"stageIndex":1,"actorId":4,"type":"human","approvedNodeId":"right"},
			{"stageIndex":2,"actorId":4,"type":"human","returnTo":0},
			{"stageIndex":0,"actorId":1,"type":"summary","text":"新版"}]}`
	next := strings.Replace(state, `"stageIndex":1`, `"stageIndex":2`, 1)
	if err := checkCollabRevision(ctx, tx, state, next); err != nil {
		t.Fatal(err)
	}
	for _, item := range [][2]string{
		{`"inputs":[],"approverId"`, `"inputs":["left"],"approverId"`},
		{`"approvedNodeId":"right"`, `"approvedNodeId":"left"`},
		{`"actorId":4,"type":"human","approvedNodeId"`, `"actorId":5,"type":"human","approvedNodeId"`},
		{`"returnTo":0`, `"returnTo":1`},
		{`"slot":"custom"`, `"slot":"freeze"`},
		{`"id":"right","slot"`, `"id":"right","nodePolicy":{},"slot"`},
		{`"type":"summary","text":"完成"`, `"type":"summary","text":"完成","nodeOutput":{"inputs":["other"]}`},
		{`"type":"summary","text":"完成"`, `"type":"summary","text":"完成","inputRevision":9`},
	} {
		if err := checkCollabRevision(ctx, tx, strings.Replace(state, item[0], item[1], 1), strings.Replace(next, item[0], item[1], 1)); err == nil {
			t.Fatal("accepted invalid reuse", item)
		}
	}
}
