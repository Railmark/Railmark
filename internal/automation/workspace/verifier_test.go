package workspace

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestOfflineVerification(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("macOS sandbox")
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "private.txt"), []byte("sentinel"), 0600); err != nil {
		t.Fatal(err)
	}
	for file, body := range map[string]string{"calc.go": "package calc\nfunc Add() int {return 3}", "calc_test.go": `package calc
import ("testing";"os")
func TestAdd(t *testing.T){if Add()!=3{t.Fatal("wrong")}; if _,err:=os.ReadFile("` + filepath.Join(dir, "private.txt") + `");err==nil{t.Fatal("unrestricted")}}`} {
		if err := os.WriteFile(filepath.Join(dir, file), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	status, report := verifyPackages(t.Context(), dir, []fileDelta{{Change: Change{Path: "calc.go", Status: "M"}}})
	if status != "passed" {
		t.Fatal(status, report)
	}
	t.Log(report)
}

func TestReportGates(t *testing.T) {
	for _, tt := range []struct{ raw, status string }{
		{`{"Action":"pass"}`, "manual"},
		{`{"Action":"fail","Test":"TestLimit"}`, "failed"},
		{`{"Action":"build-fail"}`, "failed"},
		{`{"Action":"skip","Test":"TestSkip"}`, "manual"},
	} {
		if got, _ := testReport([]byte(tt.raw), nil); got != tt.status {
			t.Errorf("%s got %s", tt.raw, got)
		}
	}
}

func TestNodeVerification(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("macOS sandbox")
	}
	if os.Getenv("RAILMARK_NODE_TEST") != "1" {
		t.Skip("requires standalone Node.js runtime with TypeScript support")
	}
	dir := t.TempDir()
	test := `import test from "node:test"
import assert from "node:assert/strict"
import { canRetry } from "./refund.ts"
test("retry limit",()=>{assert.equal(canRetry(2),true);assert.equal(canRetry(3),false)})`
	if err := os.WriteFile(filepath.Join(dir, "refund.test.ts"), []byte(test), 0600); err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct{ condition, want string }{{"n<=3", "failed"}, {"n<3", "passed"}} {
		if err := os.WriteFile(filepath.Join(dir, "refund.ts"), []byte("export function canRetry(n:number){return "+tt.condition+"}"), 0600); err != nil {
			t.Fatal(err)
		}
		status, report := verifyPackages(t.Context(), dir, []fileDelta{{Change: Change{Path: "refund.ts", Status: "M"}}})
		if status != tt.want {
			t.Fatal(status, report)
		}
		t.Log(status, report)
	}
}
