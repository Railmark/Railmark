// Package mem0 targets the self-hosted Mem0 v2.2.1 REST service only.
package mem0

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"railmark/lib/i18n"
)

type Config struct {
	Enabled     bool
	Endpoint    string
	APIKey      string
	AllowRemote bool
}

func (c Config) trusted() bool {
	u, err := url.Parse(c.Endpoint)
	if err != nil || u.User != nil || u.Hostname() == "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" ||
		u.Path != "" || strings.ContainsAny(c.Endpoint, "#%\\") || strings.TrimSpace(c.APIKey) == "" {
		return false
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if host == "mem0.ai" || strings.HasSuffix(host, ".mem0.ai") {
		return false
	}
	local := net.ParseIP(host).IsLoopback()
	return local && (u.Scheme == "http" || u.Scheme == "https") || c.AllowRemote && u.Scheme == "https"
}

type remote struct {
	ID       string
	User     string `json:"user_id"`
	Metadata struct {
		Owner  string `json:"rm_owner"`
		Source string `json:"rm_source"`
	}
}
type response struct{ Results []remote }

type session struct {
	Adapter
	client *http.Client
}

func (a Adapter) open() *session {
	transport := &http.Transport{ResponseHeaderTimeout: 2 * time.Second, MaxResponseHeaderBytes: 32 << 10}
	return &session{a, &http.Client{Transport: transport, Timeout: 3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

var failed = i18n.New("记忆服务请求失败")

func (s *session) request(ctx context.Context, method, path string, body any) ([]remote, error) {
	if s.Check(ctx) != nil {
		return nil, failed
	}
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, failed
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, s.Config.Endpoint+path, reader)
	if err != nil {
		return nil, failed
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-API-Key", s.Config.APIKey)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, failed
	}
	defer resp.Body.Close()
	if method == "DELETE" && resp.StatusCode == 404 {
		return nil, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, failed
	}
	if method == "DELETE" {
		return nil, nil
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20+1))
	var v response
	if err != nil || len(b) > 1<<20 || json.Unmarshal(b, &v) != nil || v.Results == nil || len(v.Results) > 1000 {
		return nil, failed
	}
	return v.Results, nil
}
