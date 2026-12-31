package workflow

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/git"
	"railmark/internal/railmark"
	"railmark/internal/testcli"
)

// Use the actual provider subprocess paths, including stdin and argv on Windows.
func TestMain(m *testing.M) {
	if len(os.Args) == 3 && os.Args[1] == "--railmark-automation-files" {
		if automation.ServeFiles(os.Args[2], os.Stdin, os.Stdout) != nil {
			os.Exit(1)
		}
		os.Exit(0)
	}
	name := strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe")
	if name == "tokensave" {
		os.Exit(runFakeTokenSave(os.Args[1:]))
	}
	log := os.Getenv("RAILMARK_CAPTURE")
	if log == "" || (name != "codex" && name != "claude") {
		os.Exit(m.Run())
	}
	body, err := io.ReadAll(os.Stdin)
	if err != nil || os.WriteFile(log, body, 0600) != nil || os.WriteFile(log+".flags", []byte(strings.Join(os.Args, " ")), 0600) != nil {
		os.Exit(2)
	}
	if syncDir := os.Getenv("RAILMARK_DRAFT_SYNC"); syncDir != "" {
		_ = os.WriteFile(filepath.Join(syncDir, "ready"), []byte(fmt.Sprint(os.Getpid())), 0600)
		for range 400 {
			if _, err := os.Stat(filepath.Join(syncDir, "release")); err == nil {
				break
			}
			sleepDraftSync()
		}
	}
	draftOut := os.Getenv("RAILMARK_DRAFT_OUT")
	if name == "codex" {
		i := slices.Index(os.Args, "--output-last-message")
		out := "完成"
		if draftOut != "" {
			out = draftOut
		}
		if i < 0 || os.WriteFile(os.Args[i+1], []byte(out), 0600) != nil {
			os.Exit(3)
		}
	} else {
		if mode := os.Getenv("RAILMARK_TEST_WORKFLOW"); mode != "" {
			if err := fixtureEdit(mode); err != nil {
				os.Exit(5)
			}
		}
		if value := os.Getenv("RAILMARK_EDIT"); value == "1" || value == "2" {
			if os.WriteFile("edit.ts", []byte("export const n = "+value), 0600) != nil {
				os.Exit(4)
			}
		}
		if draftOut != "" {
			fmt.Printf(`{"type":"result","subtype":"success","structured_output":%s}`+"\n", draftOut)
		} else if os.Getenv("RAILMARK_DEVICE") != "" {
			fmt.Println(`{"type":"result","subtype":"success","result":"LocalOnlyEditorSummary"}`)
		} else {
			fmt.Println(`{"type":"result","subtype":"success","result":"完成"}`)
		}
	}
	os.Exit(0)
}

type codeFixture struct {
	desk            *desktop.Desk
	ops             *git.GitOps
	id, dir         int64
	repo, log       string
	input           railmark.SaveRequirementInput
	event, question map[string]any
}

const decision = "国内每笔退款失败后，可额外手动重试 3 次"

func checked(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func (f *codeFixture) git(t *testing.T, args ...string) string {
	t.Helper()
	b, err := exec.Command("git", append([]string{"-C", f.repo, "-c", "user.name=Test", "-c", "user.email=test@example.org", "-c", "core.hooksPath=" + os.DevNull}, args...)...).CombinedOutput()
	if err != nil {
		t.Fatal(string(b), err)
	}
	return strings.TrimSpace(string(b))
}

func newCodeFixture(t *testing.T) *codeFixture { return newTitledFixture(t, "RefundRetry 退款") }
func newTitledFixture(t *testing.T, title string) *codeFixture {
	t.Helper()
	ctx := t.Context()
	root, err := filepath.EvalSymlinks(t.TempDir())
	checked(t, err)
	d := desktop.NewDesk(root)
	desktoptest.Start(t, d, 9)
	t.Cleanup(d.Spaces.Close)
	testcli.Home(t, root)
	for _, bot := range []string{"codex", "claude"} {
		checked(t, testcli.InstallSelf(filepath.Join(root, bot)))
	}
	t.Setenv("PATH", root+string(os.PathListSeparator)+os.Getenv("PATH"))
	f := &codeFixture{ops: git.New(d), desk: d, repo: filepath.Join(root, "repo"), log: filepath.Join(root, "stdin")}
	t.Setenv("RAILMARK_CAPTURE", f.log)
	checked(t, os.Mkdir(f.repo, 0700))
	f.git(t, "init", "-b", "main")
	checked(t, os.WriteFile(filepath.Join(f.repo, "refund.go"), []byte("package refund\nfunc RefundRetry() int { return 5 }\nfunc Process() int { return RefundRetry() }\n"), 0600))
	f.git(t, "add", ".")
	f.git(t, "commit", "-m", "fixture")
	store := d.Spaces.Current()
	_, err = store.ReadPlanning(ctx, `{"actors":[{"id":1,"enabled":true,"kind":"human"},{"id":2,"enabled":true,"kind":"human"},{"id":3,"enabled":true,"kind":"human"}],"squads":[]}`)
	checked(t, err)
	dir, err := store.ImportProject(ctx, f.repo, 0, "refund")
	checked(t, err)
	f.dir = dir.ID
	f.input = railmark.SaveRequirementInput{Title: title, Scope: "国内", Acceptance: "失败后允许重试", State: "todo",
		Projects: []railmark.ProjectLink{{DirectoryID: f.dir, Group: "backend", Branch: "main", State: "todo"}}}
	f.id, err = store.SaveRequirement(ctx, f.input)
	checked(t, err)
	f.input.ID = f.id
	f.question = map[string]any{"id": "retry-1", "question": "每笔能再试几次？", "revision": 1, "impact": "国内", "required": true, "answerState": "empty"}
	f.event = map[string]any{"requirementId": f.id, "revision": 1, "productActorId": 2, "engineerId": 1, "local": true, "questions": []any{f.question},
		"snapshot": fmt.Sprintf(`{"title":%q,"scope":"国内","implementation":"","acceptance":"失败后允许重试","children":[]}`, title)}
	f.commit(t, "submit", "product", 1)
	f.question["answer"] = decision
	f.question["answerState"] = "confirmed"
	f.question["answerActorId"] = 2
	f.commit(t, "confirm", "confirmed", 2)
	return f
}

func (f *codeFixture) commit(t *testing.T, action, status string, actor int) {
	t.Helper()
	store := f.desk.Spaces.Current()
	data, err := store.ReadPlanning(t.Context(), "")
	checked(t, err)
	var p struct{ Planning struct{ Revision int } }
	checked(t, json.Unmarshal([]byte(data), &p))
	f.event["action"] = action
	f.event["status"] = status
	f.event["actorId"] = actor
	raw, err := json.Marshal(map[string]any{"profiles": map[string]any{}, "expected": p.Planning.Revision, "key": fmt.Sprint("k", p.Planning.Revision), "events": []any{f.event}})
	checked(t, err)
	checked(t, store.CommitPlanning(t.Context(), string(raw)))
}
func (f *codeFixture) run(ctx context.Context, bot string) (string, error) {
	result, err := New(f.ops).RunRequirementAutomation(ctx, f.id, f.dir, "backend", "main", bot, &mygo.Channel[string]{})
	if err != nil {
		return "", err
	}
	if len(result.Changes) != 0 || result.Directory != "" || result.BaseCommit == "" {
		return "", fmt.Errorf("unexpected checkout: %v", result)
	}
	raw, err := os.ReadFile(f.log)
	return string(raw), err
}
func TestCodeHandoffAcrossExecutors(t *testing.T) {
	f := newCodeFixture(t)
	for _, bot := range []string{"codex", "claude"} {
		if bot == "claude" {
			f.event["engineerId"] = 3
			f.commit(t, "transfer", "confirmed", 3)
			f.commit(t, "continue", "continued", 3)
			f.input.PlannedDate = "2026-12-20"
			f.update(t)
		}
		body, err := f.run(t.Context(), bot)
		checked(t, err)
		if strings.Count(body, decision) != 1 || !strings.Contains(body, "retry-1") || !strings.Contains(body, "本地记录") {
			t.Errorf("%s: missing or duplicate decision: %s", bot, body)
		}
		flags, err := os.ReadFile(f.log + ".flags")
		checked(t, err)
		need := map[string][]string{"codex": {"--ignore-user-config", "railmark_files", "--disable shell_tool"}, "claude": {"--strict-mcp-config", "Read,Grep,Glob,Edit,Write"}}
		for _, s := range need[bot] {
			if !strings.Contains(string(flags), s) {
				t.Fatal(string(flags))
			}
		}
	}
}
