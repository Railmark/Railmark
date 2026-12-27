package workspace

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os/exec"
	"path"
	"slices"
	"strings"
)

type ChangeScope struct {
	Files     int  `json:"files"`
	Modules   int  `json:"modules"`
	Added     int  `json:"added"`
	Removed   int  `json:"removed"`
	Tests     int  `json:"tests"`
	Sensitive bool `json:"sensitive"`
}

func measureScope(files []fileDelta, diff string) *ChangeScope {
	scope := &ChangeScope{Files: len(files)}
	modules := map[string]bool{}
	for _, f := range files {
		modules[path.Dir(f.Path)] = true
		if strings.HasSuffix(f.Path, "_test.go") || nodeTest.MatchString(f.Path) {
			scope.Tests++
		}
		name := strings.ToLower(f.Path)
		if strings.Contains(name, "migration") || strings.HasSuffix(name, ".sql") ||
			strings.Contains(name, "auth") || strings.Contains(name, "permission") ||
			strings.Contains(name, "payment") || strings.Contains(name, "refund") {
			scope.Sensitive = true
		}
	}
	scope.Modules = len(modules)
	for line := range strings.SplitSeq(diff, "\n") {
		if strings.HasPrefix(line, "+") && !strings.HasPrefix(line, "+++ ") {
			scope.Added++
		}
		if strings.HasPrefix(line, "-") && !strings.HasPrefix(line, "--- ") {
			scope.Removed++
		}
	}
	return scope
}

// Only tracked tests from the clean checkout may select packages. Never run
// package scripts or trust a model-supplied command for an existing branch.
func existingTests(ctx context.Context, copy *deliveryCopy) ([]fileDelta, error) {
	names, err := copyGit(ctx, copy, "ls-files", "-z", "--", "*_test.go", "*.test.*", "*.spec.*")
	if err != nil {
		return nil, err
	}
	var tests []fileDelta
	for name := range strings.SplitSeq(names, "\x00") {
		if fs.ValidPath(name) && !excludedPath(name) && (strings.HasSuffix(name, "_test.go") || nodeTest.MatchString(name)) {
			tests = append(tests, fileDelta{Change: Change{Path: name, Status: "A"}})
		}
	}
	return tests, nil
}

type TestRun struct {
	Command  string   `json:"command"`
	ExitCode *int     `json:"exitCode,omitempty"`
	Status   string   `json:"status"`
	Passed   []string `json:"passed,omitempty"`
	Failed   []string `json:"failed,omitempty"`
}

type runsKey struct{}

func withRuns(ctx context.Context, runs *[]TestRun) context.Context {
	return context.WithValue(ctx, runsKey{}, runs)
}

func recordRun(ctx context.Context, command, status string, out []byte, err error) {
	runs, ok := ctx.Value(runsKey{}).(*[]TestRun)
	if !ok {
		return
	}
	run := TestRun{Command: command, Status: status}
	var exit *exec.ExitError
	if err == nil {
		code := 0
		run.ExitCode = &code
	} else if errors.As(err, &exit) && exit.ExitCode() >= 0 {
		code := exit.ExitCode()
		run.ExitCode = &code
	}
	var passed, failed passedACs
	for line := range strings.SplitSeq(string(out), "\n") {
		if command == "node --test" {
			if skippedTAP.MatchString(line) {
				continue
			}
			passed.add(nodeAC, line)
			if strings.HasPrefix(line, "not ok ") {
				failed.add(nodeAC, strings.TrimPrefix(line, "not "))
			}
			continue
		}
		var event struct{ Action, Test string }
		if json.Unmarshal([]byte(line), &event) != nil {
			continue
		}
		switch event.Action {
		case "pass":
			passed.add(goAC, event.Test)
		case "fail":
			failed.add(goAC, event.Test)
		}
	}
	if status == "passed" && run.ExitCode != nil && *run.ExitCode == 0 {
		run.Passed = slices.DeleteFunc(passed, func(id string) bool { return slices.Contains(failed, id) })
	}
	if status == "failed" {
		run.Failed = failed
	}
	*runs = append(*runs, run)
}
