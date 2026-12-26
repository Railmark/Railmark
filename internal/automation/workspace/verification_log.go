package workspace

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"time"

	"railmark/internal/automation/store"
)

type verificationLog struct {
	data, id string
	err      error
}

func (l *verificationLog) append(raw []byte) {
	if !store.Artifact(l.id) {
		l.err = store.Unsafe
		return
	}
	r, e := store.Open(l.data, "workflow-receipts", false)
	if e != nil {
		l.err = e
		return
	}
	defer r.Close()
	f, e := r.OpenFile(fmt.Sprintf("%s-%d.verify.log", l.id, time.Now().UnixNano()), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		l.err = e
		return
	}
	_, l.err = f.Write(raw[:min(len(raw), 256<<10)])
	if e = f.Close(); e != nil {
		l.err = e
	}
}

// Classify events locally. No test name, path, stdout, or stderr is copied.
func sharedGoReport(raw []byte, status string) string {
	if status == "passed" {
		var cases passedACs
		for line := range bytes.SplitSeq(raw, []byte{'\n'}) {
			var event struct{ Action, Test string }
			if json.Unmarshal(line, &event) == nil && event.Action == "pass" {
				cases.add(goAC, event.Test)
			}
		}
		return cases.summary("GO_TEST_PASSED · 隔离行为测试通过")
	}
	if bytes.Contains(raw, []byte("cannot find package")) || bytes.Contains(raw, []byte("is not in std")) {
		return "GO_DEPENDENCY · 隔离环境缺少依赖，请在本机核对依赖"
	}
	for line := range bytes.SplitSeq(raw, []byte{'\n'}) {
		var e struct{ Action string }
		if json.Unmarshal(line, &e) == nil && e.Action == "build-fail" {
			return "GO_BUILD_FAILED · 编译失败，请检查本机编译日志"
		}
	}
	if status == "failed" {
		return "GO_TEST_FAILED · 行为测试失败，请在本机核对失败断言"
	}
	return "GO_NOT_VERIFIED · 未取得有效测试结果，请检查工具链并补充实测证据"
}
