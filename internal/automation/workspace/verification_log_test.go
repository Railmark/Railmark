package workspace

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestSharedVerificationKeepsDiagnosticsOnDevice(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("requires macOS offline verifier")
	}
	data, work := t.TempDir(), t.TempDir()
	if err := os.Mkdir(filepath.Join(data, "workflow-receipts"), 0700); err != nil {
		t.Fatal(err)
	}
	for n, s := range map[string]string{"sample.go": "package sample", "sample_test.go": `package sample
import "testing"
func TestPrivateName(t *testing.T){t.Fatal("PRIVATE_DIAGNOSTIC /Users/private/work")}`} {
		if err := os.WriteFile(filepath.Join(work, n), []byte(s), 0600); err != nil {
			t.Fatal(err)
		}
	}
	log := verificationLog{data: data, id: "20261223-1"}
	status, summary := verifyPackagesLog(t.Context(), work, []fileDelta{{Change: Change{Path: "sample.go", Status: "M"}}}, log.append)
	if status != "failed" || !strings.Contains(summary, "GO_TEST_FAILED") || strings.Contains(summary, "PrivateName") || strings.Contains(summary, "PRIVATE") || strings.Contains(summary, "/Users") || log.err != nil {
		t.Fatal(status, summary, log.err)
	}
	logs, err := filepath.Glob(filepath.Join(data, "workflow-receipts", "*.verify.log"))
	if err != nil || len(logs) != 1 {
		t.Fatal("missing local diagnostics", err)
	}
	b, err := os.ReadFile(logs[0])
	if err != nil || !strings.Contains(string(b), "PRIVATE_DIAGNOSTIC") {
		t.Fatal("local failure lost", err)
	}
}
