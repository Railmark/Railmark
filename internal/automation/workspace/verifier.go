package workspace

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
)

// Never execute a command supplied by a Bot, package script or workspace.
// Run only copied package sources with a fresh cache, no modules, no cgo,
// no network and no access to the user's home or credential environment.
const profile = `(version 1)
(deny default)
(import "system.sb")
(deny network*)
(allow sysctl-read)
(allow file-read-metadata)
(allow file-read* (subpath "/System") (subpath "/usr/lib") (subpath "/Library/Apple")
 (literal "/dev/null") (literal "/dev/urandom") (subpath (param "GO")) (subpath (param "WORK")))
(allow file-write* (subpath (param "WORK")) (literal "/dev/null"))
(allow process-fork)
(allow process-exec (subpath (param "GO")) (subpath (param "WORK")))
(allow signal (target self))`

func verifyPackages(ctx context.Context, dir string, files []fileDelta) (string, string) {
	return verifyPackagesLog(ctx, dir, files, nil)
}
func verifyPackagesLog(ctx context.Context, dir string, files []fileDelta, localLog func([]byte)) (string, string) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return "manual", "无法打开验证副本"
	}
	defer root.Close()
	return verifyRootPackages(ctx, root, files, localLog)
}

func verifyRootPackages(ctx context.Context, root *os.Root, files []fileDelta, localLog func([]byte)) (string, string) {
	if runtime.GOOS != "darwin" {
		return "manual", "当前平台无可用隔离测试器，请人工验证"
	}
	dir := root.Name()
	packages := []string{}
	for _, f := range files {
		if (strings.HasSuffix(f.Path, "_test.go") || nodeTest.MatchString(f.Path)) && f.Status != "??" && f.Status != "A" {
			return "failed", "既有测试已修改或删除，请保留原有测试后重试"
		}
		pkg := filepath.Dir(f.Path)
		if !slices.Contains(packages, pkg) {
			packages = append(packages, pkg)
		}
	}
	if len(packages) > 8 {
		return "manual", "变更涉及超过八个包，请拆分验证"
	}
	goOnly, nodeOnly := true, true
	for _, f := range files {
		goOnly = goOnly && strings.HasSuffix(f.Path, ".go")
		nodeOnly = nodeOnly && nodeSource.MatchString(f.Path)
	}
	if nodeOnly {
		return verifyNode(ctx, root, dir, packages, localLog)
	}
	if !goOnly {
		return "manual", "混合语言或不支持的文件类型，请人工验证"
	}
	temp, err := os.MkdirTemp("", "railmark-check-")
	if err != nil {
		return "manual", "无法创建隔离测试目录"
	}
	defer os.RemoveAll(temp)
	parent, err := filepath.EvalSymlinks(temp)
	if err != nil {
		return "manual", "无法解析测试目录"
	}
	goroot, err := filepath.EvalSymlinks(runtime.GOROOT())
	if err != nil || !filepath.IsAbs(goroot) || !outside(goroot, dir) {
		return "manual", "未找到可信 Go 工具链"
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	var results []string
	for index, pkg := range packages {
		work := filepath.Join(parent, fmt.Sprintf("pkg%d", index))
		dest := filepath.Join(work, "src")
		if os.MkdirAll(dest, 0700) != nil {
			return "manual", "无法创建测试包"
		}
		names, err := fs.ReadDir(root.FS(), filepath.ToSlash(pkg))
		if err != nil {
			return "manual", "无法列出测试文件"
		}
		total := 0
		for _, item := range names {
			name := item.Name()
			if item.IsDir() || !strings.HasSuffix(name, ".go") {
				continue
			}
			body, err := readSource(root, filepath.ToSlash(filepath.Join(pkg, name)))
			total += len(body)
			if err != nil || total > 8<<20 || os.WriteFile(filepath.Join(dest, name), []byte(body), 0600) != nil {
				return "manual", "无法完整复制 Go 包"
			}
		}
		env := []string{"HOME=" + work, "TMPDIR=" + work, "GOROOT=" + goroot, "GOCACHE=" + filepath.Join(work, "cache"),
			"PATH=" + filepath.Join(goroot, "bin"), "GO111MODULE=off", "GOENV=off", "GOWORK=off", "GOTOOLCHAIN=local", "CGO_ENABLED=0", "GOPROXY=off", "GOTELEMETRY=off"}
		out, err := cli.Command(ctx, "/usr/bin/sandbox-exec", dest, env, nil, "-D", "GO="+goroot, "-D", "WORK="+work, "-p", profile,
			filepath.Join(goroot, "bin", "go"), "test", "-json", "-count=1", "-timeout=20s", "-vet=off", ".")

		status, report := testReport(out, err)
		recordRun(ctx, "go test -json -count=1 -timeout=20s -vet=off .", status, out, err)
		if localLog != nil {
			if status != "passed" {
				localLog(out)
			}
			report = sharedGoReport(out, status)
			results = append(results, fmt.Sprintf("包 %d · %s", index+1, report))
		} else {
			results = append(results, pkg+" · "+report)
		}
		if status != "passed" {
			return status, strings.Join(results, "\n")
		}
	}
	return "passed", "隔离 go test -count=1\n" + strings.Join(results, "\n")
}

func testReport(out []byte, err error) (string, string) {
	var passed []string
	var logs []string
	ok := false
	failed := false
	for line := range strings.SplitSeq(string(out), "\n") {
		var event struct{ Action, Test, Output string }
		if json.Unmarshal([]byte(line), &event) != nil {
			continue
		}
		switch event.Action {
		case "pass":
			if event.Test == "" {
				ok = true
			} else if len(passed) < 32 {
				passed = append(passed, event.Test)
			}
		case "fail":
			failed = true
		case "build-fail":
			failed = true
		case "output", "build-output":
			if s := strings.TrimSpace(event.Output); s != "" && !evidence.Sensitive(s) && len(s) < 512 {
				logs = append(logs, s)
			}
		}
	}
	if err != nil || !ok || failed {
		detail := strings.Join(logs[max(0, len(logs)-6):], "\n")
		if strings.Contains(detail, "cannot find package") || strings.Contains(detail, "is not in std") {
			return "manual", "隔离环境缺少依赖，请人工验证。" + detail
		}
		if !failed && len(passed) == 0 {
			return "manual", "隔离测试未能完成，请核对依赖、编译和工具链。" + detail
		}
		return "failed", "隔离测试未通过。" + detail
	}
	if len(passed) == 0 {
		return "manual", "未执行有效测试，请补充实测证据"
	}
	return "passed", "通过 " + strings.Join(passed, ", ")
}
