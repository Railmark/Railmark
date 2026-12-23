package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeLocalFixtureReceipt(t *testing.T, dataDir, id, base, digest string) {
	t.Helper()
	dir := filepath.Join(dataDir, "workflow-receipts")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(localReceiptMeta{Target: "target-hash", Base: base, Digest: digest})
	if err := os.WriteFile(filepath.Join(dir, id+".json"), raw, 0600); err != nil {
		t.Fatal(err)
	}
}

func TestAutomationDirectorySymlinkAndProbeBoundaries(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	dataDir := f.desk.spaces.dir
	validDigest := fmt.Sprintf("%x", sha256.Sum256([]byte("body")))
	validBase := "0123456789abcdef0123456789abcdef01234567"

	// 1. Before automation directory exists: valid ID is missing (not invalid), invalid ID is invalid.
	probes := a.LocalWorkflowArtifactStatuses([]string{"20261223-100", "../escape", "20261223-1\\bad", "20261223-1\x00"})
	if probes[0].State != ArtifactMissing {
		t.Fatalf("expected missing when automation root absent, got %+v", probes[0])
	}
	for _, p := range probes[1:] {
		if p.State != ArtifactInvalid {
			t.Fatalf("expected invalid for %q, got %+v", p.Artifact, p)
		}
	}

	// 2. Normal automation root + valid directory + valid receipt -> present and openable.
	base := filepath.Join(dataDir, "automation")
	if err := os.MkdirAll(filepath.Join(base, "20261223-100"), 0700); err != nil {
		t.Fatal(err)
	}
	writeLocalFixtureReceipt(t, dataDir, "20261223-100", validBase, validDigest)
	got := a.LocalWorkflowArtifactStatuses([]string{"20261223-100", "20261223-999"})
	if got[0].State != ArtifactPresent || got[1].State != ArtifactMissing {
		t.Fatalf("unexpected normal probes: %+v", got)
	}
	resolved, err := a.resolveAutomationDirectory("20261223-100")
	if err != nil || filepath.Base(resolved) != "20261223-100" {
		t.Fatalf("expected valid artifact resolution, got %q err=%v", resolved, err)
	}
	// Historical absolute path strictly inside automation root still works.
	if _, err := a.resolveAutomationDirectory(filepath.Join(base, "20261223-100")); err != nil {
		t.Fatalf("expected trusted historical absolute path to work, got %v", err)
	}
	// Absolute path outside automation root is rejected.
	outside := t.TempDir()
	if _, err := a.resolveAutomationDirectory(outside); err == nil {
		t.Fatal("expected outside absolute path to be rejected")
	}

	// 3. Target artifact is a symlink -> invalid & rejected.
	link := filepath.Join(base, "20261223-200")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	linkProbe := a.LocalWorkflowArtifactStatuses([]string{"20261223-200"})
	if linkProbe[0].State != ArtifactInvalid {
		t.Fatalf("expected symlink target invalid, got %+v", linkProbe[0])
	}
	if _, err := a.resolveAutomationDirectory("20261223-200"); err == nil || !strings.Contains(err.Error(), "任务目录不可用") {
		t.Fatalf("expected symlink target open error, got %v", err)
	}

	// 4. Receipt missing or symlink -> invalid (blocks acceptance).
	if err := os.MkdirAll(filepath.Join(base, "20261223-300"), 0700); err != nil {
		t.Fatal(err)
	}
	noReceipt := a.LocalWorkflowArtifactStatuses([]string{"20261223-300"})
	if noReceipt[0].State != ArtifactInvalid {
		t.Fatalf("expected missing receipt invalid, got %+v", noReceipt[0])
	}
	if err := os.Symlink(filepath.Join(outside, "fake.json"), filepath.Join(dataDir, "workflow-receipts", "20261223-300.json")); err != nil {
		t.Fatal(err)
	}
	symReceipt := a.LocalWorkflowArtifactStatuses([]string{"20261223-300"})
	if symReceipt[0].State != ArtifactInvalid {
		t.Fatalf("expected symlink receipt invalid, got %+v", symReceipt[0])
	}

	writeLocalFixtureReceipt(t, dataDir, "20261223-700", validBase, validDigest)
	if got := a.LocalWorkflowArtifactStatuses([]string{"20261223-700"}); got[0].State != ArtifactInvalid {
		t.Fatalf("lost local copy reported as remote: %+v", got)
	}

	// 5. automation root itself is a symlink -> rejected everywhere (never treated as missing!).
	fx := newCodeFixture(t)
	ax := &Automation{desk: fx.desk}
	realTarget := t.TempDir()
	if err := os.MkdirAll(filepath.Join(realTarget, "20261223-400"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(realTarget, filepath.Join(fx.desk.spaces.dir, "automation")); err != nil {
		t.Fatal(err)
	}
	rootSym := ax.LocalWorkflowArtifactStatuses([]string{"20261223-400"})
	if rootSym[0].State != ArtifactInvalid {
		t.Fatalf("expected symlink automation root invalid, got %+v", rootSym[0])
	}
	if _, err := ax.resolveAutomationDirectory("20261223-400"); err == nil || !strings.Contains(err.Error(), "任务目录不可用") {
		t.Fatalf("expected symlink automation root rejected on open, got %v", err)
	}
	if len(ax.LocalWorkflowArtifacts([]string{"20261223-400"})) != 0 {
		t.Fatal("LocalWorkflowArtifacts must reject symlink automation root")
	}
}
