package workspace

import (
	"fmt"
	"strings"
	"testing"
)

func TestSharedGoACs(t *testing.T) {
	raw := []byte(`{"Action":"pass","Test":"TestAC1Check"}
{"Action":"pass","Test":"TestAC1/Users/private/secret"}
{"Action":"pass","Test":"TestAC999999_Valid"}
{"Action":"skip","Test":"TestAC2"}
{"Action":"fail","Test":"TestAC3"}
{"Action":"output","Test":"TestAC4"}
{"Action":"pass","Test":"TestAC0"}
{"Action":"pass","Test":"TestAC01"}
{"Action":"pass","Test":"TestAC1000000"}
{"Action":"pass","Test":"TestAC5lower"}
{"Action":"pass","Test":"TestOtherAC6"}
{"Action":"pass"}`)
	const base = "GO_TEST_PASSED · 隔离行为测试通过"
	if got := sharedGoReport(raw, "passed"); got != base+" · AC1,AC999999" {
		t.Fatal(got)
	}
	if got := sharedGoReport([]byte(`{"Action":"pass","Test":"TestPrivate"}`), "passed"); got != base {
		t.Fatal(got)
	}
	if got := sharedGoReport(raw, "failed"); got != "GO_TEST_FAILED · 行为测试失败，请在本机核对失败断言" {
		t.Fatal(got)
	}
}

func TestSharedRevisedACs(t *testing.T) {
	raw := []byte(`{"Action":"pass","Test":"TestAC1V2_Check"}
{"Action":"pass","Test":"TestAC2"}`)
	if got := sharedGoReport(raw, "passed"); got != "GO_TEST_PASSED · 隔离行为测试通过 · AC1V2,AC2" {
		t.Fatal(got)
	}
	if got := sharedNodeReport([]byte("ok 1 - [AC1V2] 验收\nok 2 - AC2V3 # SKIP")); got != "NODE_TEST_PASSED · Node 行为测试通过 · AC1V2" {
		t.Fatal(got)
	}
}

func TestSharedNodeACs(t *testing.T) {
	raw := []byte(`TAP version 13
ok 1 - [AC1] /Users/private/path
ok 2 - AC2 验证结果
ok 3 - AC1
ok 4 - AC3 # SKIP
ok 5 - [AC4] # todo later
not ok 6 - AC5
# ok 7 - AC6
ok 8 - AC0
ok 9 - AC01
ok 10 - AC1234567
ok 11 - [AC8
ok 12 - AC9]
ok 13 - AC10lower
ok 14 - AC999999
# pass 4`)
	const base = "NODE_TEST_PASSED · Node 行为测试通过"
	if got := sharedNodeReport(raw); got != base+" · AC1,AC2,AC999999" {
		t.Fatal(got)
	}
	if got := sharedNodeReport([]byte("ok 1 - /Users/private/test")); got != base {
		t.Fatal(got)
	}
}

func TestSharedACLimit(t *testing.T) {
	var goLog, nodeLog strings.Builder
	var expected []string
	for i := 1; i <= 40; i++ {
		fmt.Fprintf(&goLog, "{\"Action\":\"pass\",\"Test\":\"TestAC%d\"}\n", i)
		fmt.Fprintf(&nodeLog, "ok %d - AC%d\n", i, i)
		if i <= 32 {
			expected = append(expected, fmt.Sprintf("AC%d", i))
		}
	}
	for _, report := range []string{sharedGoReport([]byte(goLog.String()), "passed"), sharedNodeReport([]byte(nodeLog.String()))} {
		if !strings.HasSuffix(report, " · "+strings.Join(expected, ",")) {
			t.Fatal(report)
		}
	}
}
