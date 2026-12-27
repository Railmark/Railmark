package workspace

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
)

var nodeSource = regexp.MustCompile(`\.[cm]?[jt]s$`)
var nodeTest = regexp.MustCompile(`\.(test|spec)\.[cm]?[jt]s$`)
var passedTests = regexp.MustCompile(`(?m)^# pass [1-9][0-9]*\s*$`)

// The runtime gets access to a disposable directory and a single executable.
// Never evaluate a repository's package scripts, preload settings or dependencies.
const nodeProfile = `(version 1)
(deny default)
(import "system.sb")
(deny network*)
(allow sysctl-read file-read-metadata)
(allow file-read* (literal "/dev/null") (literal "/dev/urandom") (literal (param "NODE")) (subpath (param "WORK")))
(allow file-write* (literal "/dev/null") (subpath (param "WORK")))
(allow process-fork)
(allow process-exec (literal (param "NODE")))
(allow signal (target self))`

func verifyNode(ctx context.Context, root *os.Root, dir string, packages []string, localLog func([]byte)) (string, string) {
	home, _ := os.UserHomeDir()
	binary, err := filepath.EvalSymlinks(cli.FindCLI("node", home))
	if err != nil || !filepath.IsAbs(binary) || !outside(binary, dir) {
		return "manual", "未找到可用的 Node.js"
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	var reports []string
	for _, pkg := range packages {
		status, report := verifyNodeDir(ctx, root, pkg, binary, localLog)
		if localLog != nil {
			reports = append(reports, report)
		} else {
			reports = append(reports, pkg+" · "+report)
		}
		if status != "passed" {
			return status, strings.Join(reports, "\n")
		}
	}
	return "passed", "隔离 node --test\n" + strings.Join(reports, "\n")
}

func verifyNodeDir(ctx context.Context, root *os.Root, pkg, binary string, localLog func([]byte)) (status, report string) {
	temp, err := os.MkdirTemp("", "railmark-node-")
	if err != nil {
		return "manual", "无法创建验证目录"
	}
	defer os.RemoveAll(temp)
	work, err := filepath.EvalSymlinks(temp)
	if err != nil {
		return "manual", "无法解析验证目录"
	}
	entries, err := fs.ReadDir(root.FS(), filepath.ToSlash(pkg))
	if err != nil {
		return "manual", "无法读取测试目录"
	}
	var tests []string
	total := 0
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !nodeSource.MatchString(name) {
			continue
		}
		data, err := readSource(root, filepath.ToSlash(filepath.Join(pkg, name)))
		total += len(data)
		if err != nil || total > 8<<20 || os.WriteFile(filepath.Join(work, name), []byte(data), 0600) != nil {
			return "manual", "无法完整复制 JS/TS 源文件"
		}
		if nodeTest.MatchString(name) && strings.Contains(data, "node:test") {
			tests = append(tests, "./"+name)
		}
	}
	if len(tests) == 0 {
		return "manual", "变更目录无可用的 node:test 用例"
	}
	env := []string{"HOME=" + work, "TMPDIR=" + work, "PATH=" + filepath.Dir(binary)}
	args := []string{"-D", "NODE=" + binary, "-D", "WORK=" + work, "-p", nodeProfile, binary, "--test", "--test-reporter=tap"}
	out, err := cli.Command(ctx, "/usr/bin/sandbox-exec", work, env, nil, append(args, tests...)...)
	defer func() { recordRun(ctx, "node --test", status, out, err) }()
	if localLog != nil && (err != nil || !passedTests.Match(out)) {
		localLog(out)
	}
	if len(out) == 0 || strings.Contains(string(out), "ERR_MODULE_NOT_FOUND") || strings.Contains(string(out), "MODULE_NOT_FOUND") {
		return "manual", "隔离环境缺少 Node.js 运行支持或模块依赖"
	}
	if localLog != nil {
		if err != nil {
			return "failed", "NODE_TEST_FAILED · Node 行为测试失败，请在本机检查断言及运行错误"
		}
		if !passedTests.Match(out) {
			return "manual", "NODE_NO_TEST · 未执行有效测试，请补充实测证据"
		}
		return "passed", sharedNodeReport(out)
	}
	var lines []string
	for line := range strings.SplitSeq(string(out), "\n") {
		if (strings.HasPrefix(line, "ok ") || strings.HasPrefix(line, "not ok ") || strings.HasPrefix(line, "# pass ")) && len(line) < 300 && !evidence.Sensitive(line) && len(lines) < 32 {
			lines = append(lines, line)
		}
	}
	if err != nil {
		return "failed", "Node 测试未通过。" + strings.Join(lines, "\n")
	}
	if !passedTests.Match(out) {
		return "manual", "没有有效的 Node 测试结果"
	}
	return "passed", strings.Join(lines, "\n")
}
