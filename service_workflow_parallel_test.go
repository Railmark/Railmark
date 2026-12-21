package main

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"railmark/internal/railmark"
)

func TestWorkflowParallelRepositories(t *testing.T) {
	f := newCodeFixture(t)
	ctx := t.Context()
	a := &Automation{desk: f.desk}
	repo := filepath.Join(filepath.Dir(f.repo), "frontend")
	f.git(t, "clone", "--no-local", f.repo, repo)
	d, err := f.desk.current().ImportProject(ctx, repo, 0, "web")
	checked(t, err)
	f.input.Projects = append(f.input.Projects, railmark.ProjectLink{DirectoryID: d.ID, Group: "frontend", Branch: "main", State: "todo"})
	f.update(t)
	t.Setenv("RAILMARK_EDIT", "1")
	orders := []WorkflowTarget{f.order(), f.order()}
	orders[1].DirectoryID = d.ID
	orders[1].Group = "frontend"
	type outcome struct {
		index    int
		artifact string
		err      error
	}
	results := make(chan outcome, 2)
	for i, order := range orders {
		go func() {
			r, e := a.EditWorkflow(ctx, order, nil)
			if e == nil {
				order.Artifact = r.Artifact
				v, err := a.VerifyWorkflow(ctx, order, false)
				if err != nil {
					e = err
				} else if v.Digest != r.Digest {
					e = fmt.Errorf("changed digest")
				}
			}
			results <- outcome{i, r.Artifact, e}
		}()
	}
	for range orders {
		result := <-results
		if result.err != nil {
			t.Error(result.err)
		}
		orders[result.index].Artifact = result.artifact
	}
	if t.Failed() {
		return
	}
	if orders[0].Artifact == orders[1].Artifact {
		t.Fatal("shared artifact")
	}
	orders[0].Artifact = orders[1].Artifact
	if _, err := a.VerifyWorkflow(ctx, orders[0], false); err == nil {
		t.Fatal("accepted receipt from another repo")
	}
	for _, dir := range []string{f.repo, repo} {
		if _, e := os.Stat(filepath.Join(dir, "edit.ts")); !os.IsNotExist(e) {
			t.Fatal("modified original")
		}
	}
}
