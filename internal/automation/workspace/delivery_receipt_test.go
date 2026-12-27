package workspace

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func TestExistingBranchReceipt(t *testing.T) {
	repo, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	location := filepath.Join(t.TempDir(), "automation")
	for _, args := range [][]string{
		{"init", "--initial-branch=main"},
		{"-c", "user.name=test", "-c", "user.email=t@example.org", "commit", "--allow-empty", "-m", "seed"},
	} {
		if _, err := repositoryGit(ctx, repo, args...); err != nil {
			t.Fatal(err)
		}
	}
	task := Task{Directory: repo, Branch: "main", Workflow: &WorkOrder{Target: "bound"}}
	copy, base, err := checkout(ctx, location, task)
	if err != nil {
		t.Fatal(err)
	}
	defer copy.close(true)
	r := RunResult{Directory: copy.root.Name(), BaseCommit: base, Existing: true}
	if task.Workflow.seal(ctx, location, copy, &r) == nil {
		t.Fatal("unrequested zero-change delivery allowed")
	}
	task.Workflow.AllowExisting = true
	if err := task.Workflow.seal(ctx, location, copy, &r); err != nil {
		t.Fatal(err)
	}
	task.Workflow.Previous = r.Artifact
	v, err := Verify(ctx, location, task, true)
	if err != nil || !v.Existing || v.Status != "manual" || v.Digest != r.Digest || len(v.Runs) > 0 {
		t.Fatalf("unexpected receipt %+v %v", v, err)
	}
	if err := copy.root.WriteFile("changed.go", []byte("package safe"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := Verify(ctx, location, task, false); err == nil {
		t.Fatal("modified baseline copy accepted")
	}
}

func TestVerificationRunExitAndCases(t *testing.T) {
	var runs []TestRun
	ctx := withRuns(t.Context(), &runs)
	recordRun(ctx, "node --test", "passed", []byte("ok 1 - AC1V2\nok 2 - AC2 # skip"), nil)
	err := exec.Command("git", "rev-parse", "--verify", "refs/heads/nonexistent-test-branch").Run()
	recordRun(ctx, "go test", "failed", []byte(`{"Action":"fail","Test":"TestAC3"}`), err)
	recordRun(ctx, "go test", "manual", nil, context.Canceled)
	if *runs[0].ExitCode != 0 || len(runs[0].Passed) != 1 || runs[0].Passed[0] != "AC1V2" ||
		runs[1].ExitCode == nil || *runs[1].ExitCode == 0 || runs[1].Failed[0] != "AC3" || runs[2].ExitCode != nil {
		t.Fatalf("unexpected runs %+v", runs)
	}
}

func TestRepositoryWriterCancellation(t *testing.T) {
	info, err := os.Stat(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	release, err := queueWriter(t.Context(), info)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	if _, err := queueWriter(ctx, info); err != context.DeadlineExceeded {
		t.Fatal("concurrent writer entered")
	}
	next := make(chan error, 1)
	go func() {
		done, err := queueWriter(t.Context(), info)
		if err == nil {
			done()
		}
		next <- err
	}()
	select {
	case <-next:
		t.Fatal("cancelled waiter released active writer")
	case <-time.After(20 * time.Millisecond):
	}
	release()
	select {
	case err := <-next:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("next writer blocked")
	}
}
