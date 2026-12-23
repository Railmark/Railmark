package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"railmark/lib/i18n"
)

type cloudSessionState struct {
	mu             sync.Mutex
	scope          string
	cloudTeamID    int64
	endpoint       string
	publishableKey string
	accessToken    string
}

func (s *cloudSessionState) clear() {
	s.mu.Lock()
	s.scope = ""
	s.cloudTeamID = 0
	s.endpoint = ""
	s.publishableKey = ""
	s.accessToken = ""
	s.mu.Unlock()
}

func (s *cloudSessionState) clearIfMismatch(scope string) {
	s.mu.Lock()
	if s.scope != "" && s.scope != scope {
		s.scope = ""
		s.cloudTeamID = 0
		s.endpoint = ""
		s.publishableKey = ""
		s.accessToken = ""
	}
	s.mu.Unlock()
}

func (s *cloudSessionState) snapshot(scope string, teamID int64) (cloudSessionState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.scope == "" || s.scope != scope || s.cloudTeamID != teamID || s.endpoint == "" || s.publishableKey == "" || s.accessToken == "" {
		return cloudSessionState{}, false
	}
	return cloudSessionState{
		scope: s.scope, cloudTeamID: s.cloudTeamID,
		endpoint: s.endpoint, publishableKey: s.publishableKey, accessToken: s.accessToken,
	}, true
}

func isServiceRoleKey(key string) bool {
	key = strings.TrimSpace(key)
	if strings.HasPrefix(key, "sb_secret_") {
		return true
	}
	parts := strings.Split(key, ".")
	if len(parts) != 3 {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return false
	}
	var claims struct {
		Role string `json:"role"`
	}
	return json.Unmarshal(raw, &claims) == nil && strings.EqualFold(claims.Role, "service_role")
}

// Set by the desktop build from the same deployment configuration as Next.
var deploymentSupabaseURL, deploymentPublishableKey string

func validPublishableKey(key string) bool {
	pin := deploymentPublishableKey
	if mygo.IsDev() && pin == "" {
		pin = strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"))
	}
	return pin != "" && pin == strings.TrimSpace(key) && !isServiceRoleKey(pin)
}

func validateCloudEndpoint(raw string) (string, error) {
	raw = strings.TrimRight(strings.TrimSpace(raw), "/")
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Hostname() == "" || u.RawQuery != "" || u.ForceQuery ||
		u.Fragment != "" || (u.Path != "" && u.Path != "/") || strings.ContainsAny(raw, "#%\\") {
		return "", i18n.New("云端授权端点无效")
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	ip := net.ParseIP(host)
	local := ip != nil && ip.IsLoopback()
	if !(local && (u.Scheme == "http" || u.Scheme == "https")) && u.Scheme != "https" {
		return "", i18n.New("云端授权端点必须使用 HTTPS 或本机回环地址")
	}
	pinned := deploymentSupabaseURL
	if mygo.IsDev() && pinned == "" {
		pinned = strings.TrimRight(strings.TrimSpace(os.Getenv("RAILMARK_SUPABASE_URL")), "/")
		if pinned == "" {
			pinned = strings.TrimRight(strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_URL")), "/")
		}
	}
	if (!mygo.IsDev() && u.Scheme != "https") || pinned == "" || !strings.EqualFold(raw, pinned) {
		return "", i18n.New("云端授权端点与已配置环境不匹配")
	}
	return raw, nil
}

type parsedGitScope struct {
	profile string
	origin  string
	userID  string
	teamID  int64
}

func parseCloudGitScope(scope string) (parsedGitScope, error) {
	var parts []json.RawMessage
	if err := json.Unmarshal([]byte(scope), &parts); err != nil || len(parts) != 3 {
		return parsedGitScope{}, i18n.New("云端作用域标识无效")
	}
	var profile, scopeKey string
	if json.Unmarshal(parts[0], &profile) != nil || json.Unmarshal(parts[1], &scopeKey) != nil {
		return parsedGitScope{}, i18n.New("云端作用域标识无效")
	}
	profile = strings.TrimSpace(profile)
	last := strings.LastIndex(scopeKey, ":")
	if last <= 0 {
		return parsedGitScope{}, i18n.New("云端作用域缺少团队信息")
	}
	teamID, err := strconv.ParseInt(scopeKey[last+1:], 10, 64)
	if err != nil || teamID <= 0 {
		return parsedGitScope{}, i18n.New("云端作用域团队标识无效")
	}
	rest := scopeKey[:last]
	prev := strings.LastIndex(rest, ":")
	if prev < 0 {
		return parsedGitScope{}, i18n.New("云端作用域缺少用户身份")
	}
	origin := strings.TrimRight(rest[:prev], "/")
	userID := strings.TrimSpace(rest[prev+1:])
	if profile == "" || origin == "" || userID == "" {
		return parsedGitScope{}, i18n.New("云端作用域信息不完整")
	}
	return parsedGitScope{profile: profile, origin: origin, userID: userID, teamID: teamID}, nil
}

func newCloudAuthClient() *http.Client {
	return &http.Client{
		Transport:     &http.Transport{ResponseHeaderTimeout: 5 * time.Second, MaxResponseHeaderBytes: 32 << 10},
		Timeout:       8 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

func cloudGetJSON(ctx context.Context, client *http.Client, sess cloudSessionState, path string, out any) (time.Time, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sess.endpoint+path, nil)
	if err != nil {
		return time.Time{}, i18n.New("无法构建云端授权请求")
	}
	req.Header.Set("apikey", sess.publishableKey)
	req.Header.Set("Authorization", "Bearer "+sess.accessToken)
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return time.Time{}, ctx.Err()
		}
		return time.Time{}, i18n.New("无法连接云端授权服务")
	}
	defer resp.Body.Close()
	serverNow := time.Now()
	if d, err := http.ParseTime(resp.Header.Get("Date")); err == nil {
		serverNow = d
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return serverNow, i18n.New("云端登录状态失效或无团队权限")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return serverNow, i18n.Errorf("云端授权核验失败（%d）", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20+1))
	if err != nil || len(body) > 1<<20 || json.Unmarshal(body, out) != nil {
		return serverNow, i18n.New("云端授权响应无效")
	}
	return serverNow, nil
}

func cloudPostJSON(ctx context.Context, client *http.Client, sess cloudSessionState, path string, payload any, out any) (time.Time, error) {
	encoded, err := json.Marshal(payload)
	if err != nil {
		return time.Time{}, i18n.New("无法构建云端授权请求")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sess.endpoint+path, bytes.NewReader(encoded))
	if err != nil {
		return time.Time{}, i18n.New("无法构建云端授权请求")
	}
	req.Header.Set("apikey", sess.publishableKey)
	req.Header.Set("Authorization", "Bearer "+sess.accessToken)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return time.Time{}, ctx.Err()
		}
		return time.Time{}, i18n.New("无法连接云端授权服务")
	}
	defer resp.Body.Close()
	serverNow := time.Now()
	if d, err := http.ParseTime(resp.Header.Get("Date")); err == nil {
		serverNow = d
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return serverNow, i18n.New("云端登录状态失效或无团队权限")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return serverNow, i18n.Errorf("云端授权核验失败（%d）", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20+1))
	if err != nil || len(body) > 1<<20 || json.Unmarshal(body, out) != nil {
		return serverNow, i18n.New("云端授权响应无效")
	}
	return serverNow, nil
}
