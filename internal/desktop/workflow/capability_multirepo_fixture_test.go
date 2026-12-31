//go:build darwin

package workflow

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	cap "railmark/internal/automation/capability"
	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/git"
	"railmark/internal/railmark"
)

type orderRepo struct {
	id                       int64
	group, path, head, index string
}

func (r orderRepo) unchanged(t *testing.T) {
	t.Helper()
	f := codeFixture{repo: r.path}
	if f.git(t, "rev-parse", "HEAD") != r.head || f.git(t, "ls-files", "--stage") != r.index ||
		f.git(t, "status", "--porcelain=v1", "--untracked-files=all") != "" {
		t.Fatalf("%s source repository changed", r.group)
	}
}

func orderRepos(t *testing.T, bindings []cap.Binding) (*codeFixture, []orderRepo) {
	t.Helper()
	// Preserve the real Ego and CUA installations. Isolate Git and the two
	// deterministic model executables without changing the user's HOME.
	for _, p := range os.Environ() {
		k, _, _ := strings.Cut(p, "=")
		if strings.HasPrefix(k, "GIT_") {
			t.Setenv(k, "")
			checked(t, os.Unsetenv(k))
		}
	}
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	bins := t.TempDir()
	for _, n := range []string{"codex", "claude"} {
		checked(t, os.WriteFile(filepath.Join(bins, n), []byte(orderModel), 0700))
	}
	t.Setenv("PATH", bins+":"+os.Getenv("PATH"))
	d := desktop.NewDesk(t.TempDir())
	var choices []cap.Choice
	for _, b := range bindings {
		choices = append(choices, cap.Choice{Target: b.ID, Capability: b.Capability})
	}
	var actors []json.RawMessage
	for i, name := range []string{"investigate", "coder", "tester"} {
		actor := map[string]any{"id": i + 3, "teamId": 1, "kind": "bot", "enabled": true, "botEngine": "codex", "displayName": name}
		if i == 0 {
			actor["botConfig"] = map[string]any{"capabilities": choices}
		}
		actors = append(actors, json.RawMessage(orderJSON(t, actor)))
	}
	desktoptest.StartWithActors(t, d, actors)
	t.Cleanup(d.Spaces.Close)
	store := d.Spaces.Current()
	_, e := store.ReadPlanning(t.Context(), `{"actors":[{"id":1,"enabled":true,"kind":"human"},{"id":2,"enabled":true,"kind":"human"}],"squads":[]}`)
	checked(t, e)
	f := &codeFixture{ops: git.New(d), desk: d}
	f.input = railmark.SaveRequirementInput{Title: "Order O-42", Scope: "状态映射", Acceptance: "AC1 订单状态与核对结果一致", State: "todo"}
	var repos []orderRepo
	for _, group := range []string{"backend", "frontend"} {
		f.repo = t.TempDir()
		f.git(t, "init", "--template=", "-b", "main")
		source := "export const " + group + "OrderStatus = 'pending'\n"
		test := fmt.Sprintf(`import { test } from 'node:test'
import { strictEqual } from 'node:assert'
import { %[1]sOrderStatus } from './%[1]s.mjs'
test('AC1 %[1]s O-42', () => strictEqual(%[1]sOrderStatus, 'paid'))
`, group)
		checked(t, os.WriteFile(filepath.Join(f.repo, group+".mjs"), []byte(source), 0600))
		checked(t, os.WriteFile(filepath.Join(f.repo, "order.test.mjs"), []byte(test), 0600))
		f.git(t, "add", ".")
		f.git(t, "commit", "-m", group+" baseline")
		target, e := store.ImportProject(t.Context(), f.repo, 0, group)
		checked(t, e)
		repos = append(repos, orderRepo{target.ID, group, f.repo, f.git(t, "rev-parse", "HEAD"), f.git(t, "ls-files", "--stage")})
		f.input.Projects = append(f.input.Projects, railmark.ProjectLink{DirectoryID: target.ID, Group: group, Branch: "main", State: "todo"})
	}
	f.dir = repos[0].id
	f.id, e = store.SaveRequirement(t.Context(), f.input)
	checked(t, e)
	f.question = map[string]any{"id": "order-1", "question": "如何认定状态？", "revision": 1, "impact": "状态映射", "required": true, "answerState": "empty"}
	f.event = map[string]any{"requirementId": f.id, "revision": 1, "productActorId": 2, "engineerId": 1, "local": true, "questions": []any{f.question},
		"snapshot": `{"title":"Order O-42","scope":"状态映射","implementation":"","acceptance":"AC1 订单状态与核对结果一致","children":[]}`}
	f.commit(t, "submit", "product", 1)
	f.question["answer"], f.question["answerState"], f.question["answerActorId"] = "三方一致后同步两个仓库的状态映射", "confirmed", 2
	f.commit(t, "confirm", "confirmed", 2)
	return f, repos
}

func orderSources(t *testing.T, native cap.Binding) ([]cap.Binding, *atomic.Int32) {
	t.Helper()
	seen := new(atomic.Int32)
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.URL.RequestURI() != "/orders/O-42" || r.Header.Get("Cookie") != "" {
			http.Error(w, "unexpected", 403)
			return
		}
		seen.Add(1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<p id="status">已支付</p>`))
	}))
	t.Cleanup(site.Close)
	path := filepath.Join(t.TempDir(), "orders.sqlite")
	db, err := sql.Open("sqlite", path)
	checked(t, err)
	_, err = db.Exec("CREATE TABLE orders(id TEXT PRIMARY KEY,state TEXT); INSERT INTO orders VALUES ('O-42','paid'),('O-43','pending')")
	checked(t, err)
	checked(t, db.Close())
	native.Capability = "desktop.observe"
	browser := os.Getenv("RAILMARK_ORDER_BROWSER")
	if browser == "" {
		browser = "ego"
	}
	if browser != "ego" && browser != "playwright" {
		t.Fatal("unknown fixture browser")
	}
	t.Logf("Testing O-42 with %s, SQLite, AppKit and isolated backend/frontend repositories", browser)
	return []cap.Binding{
		{ID: "orders-web", Label: "O-42 Web", Provider: browser, Capability: "web.read", Endpoint: site.URL + "/orders/{orderId}", Environment: "test", Config: `{"view":"order-status","selector":"#status"}`},
		{ID: "orders-db", Label: "O-42 DB", Provider: "sqlite", Capability: "db.read", Endpoint: path, Environment: "test", Config: `{"table":"orders","keyColumn":"id","valueColumn":"state"}`},
		native,
	}, seen
}

func orderJSON(t *testing.T, value any) string {
	t.Helper()
	data, e := json.Marshal(value)
	checked(t, e)
	return string(data)
}

// The scripts only choose the next request or edit one disposable copy. They
// cannot supply any observation or verifier result. A disagreement or missing
// file fails the run before edit authorization.
const orderModel = `#!/usr/bin/env node
const fs=require("node:fs"), assert=require("node:assert/strict")
const prompt=fs.readFileSync(0,"utf8")
if(process.argv[1].endsWith("/claude")){
  const file=fs.readdirSync(".").find(s=>/^(backend|frontend)\.mjs$/.test(s))
  assert.ok(file && prompt.includes(file))
  const match=prompt.match(/O-42 verified status (paid)/)
  assert.ok(match)
  const src=fs.readFileSync(file,"utf8")
  assert.ok(src.includes("OrderStatus = 'pending'"))
  fs.writeFileSync(file,src.replace("'pending'","'"+match[1]+"'"))
  console.log(JSON.stringify({type:"result",subtype:"success",result:"fixture edited "+file}))
  process.exit(0)
}
const out=process.argv[process.argv.indexOf("--output-last-message")+1]
function reply(body){
 fs.writeFileSync(out,JSON.stringify(body))
 console.log('{"type":"turn.completed","usage":{"total_tokens":12}}')
 process.exit(0)
}
function done(summary,extra={}){reply({summary,unverifiedItems:[],...extra})}
if(prompt.startsWith("record stage "))done("fixture summary recorded")
const results=prompt.split("\n上轮请求：").slice(1).map(block=>{
 const [req,line]=block.split("\n")
 const tool=JSON.parse(JSON.parse(req)).tool
 const value=JSON.parse(line.slice(line.indexOf(": ")+2))
 if(tool.startsWith("capability_")) {
   const row=JSON.parse(value)
   assert.equal(row.status,"ok")
   return row
 }
 return value
})
function read(capability,target,input){
 reply({tool:"capability_"+capability.replace(".","_"),arguments:{version:1,capability,target,input}})
}
const params={orderId:"O-42"}
if(!results.length)read("web.read","orders-web",{view:"order-status",params})
if(results.length===1)read("db.read","orders-db",{query:"order-status",params})
if(results.length===2)read("desktop.observe","native-state",{region:"state"})
const [web,db,window]=results
assert.equal(web.value,"已支付")
assert.equal(db.comparison,"match")
assert.equal(db.value,window.value)
assert.equal(window.value,"paid")
const files=[]
for(const i of [1,2]){
 const base=3+2*(i-1)
 if(results.length===base)reply({tool:"find_files",arguments:{path:i+"/.",query:"OrderStatus = 'pending'"}})
 const path=results[base].match(/^(backend|frontend)\.mjs:1:/m)
 assert.ok(path)
 const file=path[1]+".mjs"
 if(results.length===base+1)reply({tool:"read_file",arguments:{path:i+"/"+file}})
 assert.ok(results[base+1].includes(path[1]+"OrderStatus = 'pending'"))
 files.push(file)
}
assert.equal(new Set(files).size,2)
done("O-42 verified status "+db.value,{files,observed:[web.value,db.value,window.value]})
`
