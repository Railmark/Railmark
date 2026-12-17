package workspace

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
)

// TokenSave 7.19.1. One private registry and graph per checkout. No install or MCP exposure.
type TokenSave struct {
	Binary     string
	Repository string
	Timeout    time.Duration
}

func outside(binary, repo string) bool {
	dir, err := filepath.EvalSymlinks(repo)
	if err != nil || !filepath.IsAbs(dir) {
		return false
	}
	if !strings.EqualFold(filepath.VolumeName(binary), filepath.VolumeName(dir)) {
		return true
	}
	rel, err := filepath.Rel(strings.ToLower(dir), strings.ToLower(binary))
	return err == nil && (rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)))
}

func (t TokenSave) Locate(parent context.Context, dir string, req evidence.Request) ([]evidence.Location, evidence.Result) {
	limit := t.Timeout
	if limit <= 0 || limit > 30*time.Second {
		limit = 12 * time.Second
	}
	ctx, cancel := context.WithTimeout(parent, limit)
	defer cancel()
	failed := func(reason string) ([]evidence.Location, evidence.Result) {
		if ctx.Err() != nil {
			reason = "超时或取消"
		}
		return nil, evidence.Result{Reason: reason}
	}
	bin, err := filepath.EvalSymlinks(t.Binary)
	if err != nil || !filepath.IsAbs(bin) || !outside(bin, t.Repository) || !outside(bin, dir) ||
		(runtime.GOOS == "windows" && !strings.EqualFold(filepath.Ext(bin), ".exe")) {
		return failed("工具不可用或位置不可信")
	}
	if stat, err := os.Stat(bin); err != nil || !stat.Mode().IsRegular() {
		return failed("工具不可用")
	}
	terms := searchTerms(req)
	if len(terms) == 0 {
		return failed("无可检索符号")
	}
	home, err := os.MkdirTemp("", "railmark-index-")
	if err != nil {
		return failed("临时目录不可用")
	}
	defer os.RemoveAll(home)
	project := filepath.Join(home, "src")
	if os.Mkdir(project, 0700) != nil {
		return failed("无法准备镜像")
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return failed("副本不可用")
	}
	defer root.Close()
	files, err := mirrorFiles(ctx, root, project)
	if err != nil || len(files) == 0 {
		return failed("无可索引源码")
	}
	env := []string{"PATH=", "TOKENSAVE_TELEMETRY=0", "TOKENSAVE_UPDATE_CHECK=off", "DO_NOT_TRACK=1",
		"TOKENSAVE_SKIP_AGENT_MAINTENANCE=1", "TOKENSAVE_USER_CONFIG_DIR=" + filepath.Join(home, ".tokensave"),
		"TOKENSAVE_MANAGE_RULES=0", "TOKENSAVE_AUTO_INIT=0", "TOKENSAVE_AUTO_TRACK=0", "TOKENSAVE_STATE_DIR=" + filepath.Join(home, "state"), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=" + os.DevNull}
	for _, k := range []string{"HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "TMPDIR", "TEMP", "TMP"} {
		env = append(env, k+"="+home)
	}
	if runtime.GOOS == "windows" {
		env = append(env, "SystemRoot="+os.Getenv("SystemRoot"))
	}
	run := func(args ...string) ([]byte, error) { return cli.Command(ctx, bin, project, env, nil, args...) }
	ver, err := run("--version")
	if err != nil || strings.TrimSpace(string(ver)) != "tokensave 7.19.1" {
		return failed("版本不符")
	}
	if _, err = run("init", "--no-git-hook", "--cpu-usage", "low", "."); err != nil {
		return failed("索引失败")
	}
	query := func(out any, args ...string) error {
		data, err := run(append([]string{"tool"}, args...)...)
		if err != nil || len(data) > 256<<10 {
			return errors.New("工具输出不可用")
		}
		return decodeTool(data, out)
	}
	var hits []evidence.Location
	var stats evidence.Result
	seen := map[symbol]bool{}
	for _, term := range terms {
		var defs []symbol
		if query(&defs, "search", "--json", "--format", "json", "--limit", "4", term) != nil {
			return failed("查询失败")
		}
		for _, s := range defs[:min(len(defs), 4)] {
			if len(hits) >= 7 {
				break
			}
			if seen[s] {
				continue
			}
			seen[s] = true
			stats.Hits++
			v, ok := verified(root, files, s)
			if !ok || strings.HasPrefix(v.LineText, "package ") {
				stats.Rejected++
				continue
			}
			hits = append(hits, v)
			stats.Accepted++
			var edges callers
			if query(&edges, "callers", "--json", s.Name) == nil {
				if call, ok := edges.first(root, files, s); ok {
					key := symbol{call.Symbol, call.File, call.Line}
					if !seen[key] {
						hits = append(hits, call)
						seen[key] = true
					}
				}
			}
		}
		if len(hits) >= 7 {
			break
		}
	}
	if ctx.Err() != nil {
		return failed("超时")
	}
	if len(hits) == 0 {
		stats.Reason = "无已验证的符号"
	}
	return hits, stats
}

func decodeTool(raw []byte, out any) error {
	var result struct {
		Content []struct{ Type, Text string }
		IsError bool
	}
	if json.Unmarshal(raw, &result) != nil || result.IsError || len(result.Content) != 1 || result.Content[0].Type != "text" {
		return errors.New("无效结果")
	}
	return json.Unmarshal([]byte(result.Content[0].Text), out)
}

var words = regexp.MustCompile(`[A-Za-z_][A-Za-z0-9_]{2,75}`)

func searchTerms(req evidence.Request) []string {
	text := req.Title + " " + req.Scope + " " + req.Acceptance
	if evidence.Sensitive(text) {
		return nil
	}
	var terms []string
	add := func(s string) {
		for _, t := range terms {
			if strings.EqualFold(s, t) {
				return
			}
		}
		if len(terms) < 4 && !evidence.Sensitive(s) {
			terms = append(terms, s)
		}
	}
	for _, word := range words.FindAllString(text, 12) {
		add(word)
	}
	// Small local aliases for natural-language titles. Ranking remains the graph's job.
	for _, alias := range [][2]string{{"退款", "refund"}, {"重试", "retry"}, {"支付", "payment"}, {"订单", "order"}, {"登录", "login"}, {"用户", "user"}, {"权限", "permission"}, {"搜索", "search"}} {
		if strings.Contains(text, alias[0]) {
			add(alias[1])
		}
	}
	return terms
}
