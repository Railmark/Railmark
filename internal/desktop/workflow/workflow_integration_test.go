//go:build desktopintegration

package workflow

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"railmark/internal/automation/evidence"
	"railmark/internal/desktop/git"
)

// Driven over private pipes by tests/postgres/workflow-integration.mjs. Only the
// editor CLI is a fixture; session pinning, Git identity, clones and tests are real.
func TestCloudWorkflowIntegrationPipe(t *testing.T) {
	endpoint := os.Getenv("RAILMARK_INTEGRATION_ENDPOINT")
	if endpoint == "" {
		t.Skip("requires the isolated workflow integration runner")
	}
	f := newCodeFixture(t)
	f.git(t, "remote", "add", "origin", "https://github.com/org/api.git")
	checked(t, os.WriteFile(filepath.Join(f.repo, "edit.test.mjs"), []byte(`import test from 'node:test'; import assert from 'node:assert/strict'; import {n} from './edit.ts'; test('value',()=>assert.equal(n,1))`), 0600))
	f.git(t, "add", ".")
	f.git(t, "commit", "-m", "independent acceptance")
	base := f.git(t, "rev-parse", "HEAD")
	clone := func(name, branch string) *codeFixture {
		path := filepath.Join(f.desk.Spaces.DataDir(), name)
		out, err := exec.Command("git", "clone", "--local", "--quiet", f.repo, path).CombinedOutput()
		if err != nil {
			t.Fatalf("clone: %s %v", out, err)
		}
		c := &codeFixture{desk: f.desk, repo: path}
		c.git(t, "remote", "set-url", "origin", "https://github.com/org/"+name+".git")
		if branch != "main" {
			c.git(t, "checkout", "-b", branch)
		}
		d, err := f.desk.Spaces.Current().ImportProject(t.Context(), path, 0, name)
		checked(t, err)
		c.dir = d.ID
		return c
	}
	api := f
	if os.Getenv("RAILMARK_DEVICE") == "B" {
		api = clone("api", "main")
	}
	web := clone("web", "feature")
	checked(t, os.WriteFile(filepath.Join(web.repo, "edit.test.mjs"), []byte(`import test from 'node:test'; import assert from 'node:assert/strict'; import {n} from './edit.ts'; test('web value',()=>assert.equal(n,2))`), 0600))
	web.git(t, "add", ".")
	web.git(t, "commit", "-m", "web contract")
	webBase := web.git(t, "rev-parse", "HEAD")
	t.Setenv("RAILMARK_SUPABASE_URL", endpoint)
	t.Setenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture")
	t.Setenv("RAILMARK_EDIT", "1")
	a := New(f.ops)
	g := f.ops
	repos, err := g.LocalRepositories(t.Context())
	checked(t, err)
	enc := json.NewEncoder(os.Stdout)
	identities := map[int64]string{}
	for _, repo := range repos {
		identities[repo.Directory.ID] = repo.Identity
	}
	checked(t, enc.Encode(map[string]any{"directoryId": api.dir, "identity": identities[api.dir], "base": base, "webDirectoryId": web.dir, "webIdentity": identities[web.dir]}))
	scan := bufio.NewScanner(os.Stdin)
	scan.Buffer(nil, 4<<20)
	blocked := t.TempDir()
	stopped := make(chan struct{})
	var tasks sync.WaitGroup
	var output sync.Mutex
	for scan.Scan() {
		var req struct {
			ID        int
			Method    string
			Target    WorkflowTarget
			Session   CloudSessionRequest
			Bindings  []git.GitBinding
			Artifacts []string
			Scope     string
			Test      bool
		}
		checked(t, json.Unmarshal(scan.Bytes(), &req))
		tasks.Add(1)
		go func() {
			defer tasks.Done()
			var result any
			var problem error
			switch req.Method {
			case "bind":
				problem = g.ConfigureGit(req.Scope, 1, true, req.Bindings)
			case "session":
				problem = a.ConfigureCloudSession(req.Session)
			case "block-editor":
				t.Setenv("RAILMARK_DRAFT_SYNC", blocked)
			case "await-editor":
				waitForReadyFile(t, filepath.Join(blocked, "ready"))
			case "assert-exited":
				select {
				case <-stopped:
					raw, err := os.ReadFile(filepath.Join(blocked, "ready"))
					if err != nil {
						problem = err
						break
					}
					var pid int
					if _, err = fmt.Sscan(string(raw), &pid); err != nil || pid <= 0 {
						problem = fmt.Errorf("missing worker pid")
						break
					}
					if out, err := exec.Command("ps", "-p", fmt.Sprint(pid), "-o", "pid=").Output(); err == nil || len(out) != 0 {
						problem = fmt.Errorf("revoked editor still running")
					}
				case <-time.After(10 * time.Second):
					problem = fmt.Errorf("worker did not exit after SQL revocation")
				}
			case "advance-web-base":
				web.git(t, "commit", "--allow-empty", "-m", "upstream activity")
				webBase = web.git(t, "rev-parse", "HEAD")
			case "repair-editor":
				t.Setenv("RAILMARK_EDIT", "2")
			case "damage":
				if len(req.Artifacts) != 1 || !isSafeArtifactID(req.Artifacts[0]) {
					problem = fmt.Errorf("invalid fixture artifact")
					break
				}
				path := filepath.Join(f.desk.Spaces.DataDir(), "automation", req.Artifacts[0], "edit.ts")
				problem = os.WriteFile(path, []byte("broken local copy"), 0600)
			case "edit":
				result, problem = a.EditWorkflow(t.Context(), req.Target, nil)
				if os.Getenv("RAILMARK_DRAFT_SYNC") == blocked {
					if problem == nil {
						t.Error("revoked editor returned a product")
					}
					close(stopped)
				}
			case "verify":
				result, problem = a.VerifyWorkflow(t.Context(), req.Target, req.Test)
			case "probe":
				result = a.LocalWorkflowArtifactStatuses(req.Artifacts)
			default:
				problem = fmt.Errorf("unexpected test method: %s", req.Method)
			}
			message := ""
			if problem != nil {
				message = problem.Error()
				if req.Method == "assert-exited" || req.Method == "damage" {
					t.Error(problem)
				}
			}
			output.Lock()
			defer output.Unlock()
			checked(t, enc.Encode(map[string]any{"id": req.ID, "value": result, "error": message}))
		}()
	}
	tasks.Wait()
	checked(t, scan.Err())
	prompt, err := os.ReadFile(f.log)
	checked(t, err)
	if len(prompt) > evidence.NodeBudget || strings.Count(string(prompt), "SignedLimitAnchor") != 1 {
		t.Error("final editor input violates signed evidence budget or uniqueness")
	}
	if web.git(t, "status", "--porcelain") != "" || web.git(t, "rev-parse", "HEAD") != webBase || api.git(t, "status", "--porcelain") != "" || api.git(t, "rev-parse", "HEAD") != base {
		t.Fatal("source repository changed")
	}
}
