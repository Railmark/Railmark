package bot

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"railmark/lib/i18n"
)

const (
	maxRegistryPayloadBytes = 2 << 20
	maxSkillMarkdownBytes   = 256 << 10
	registryRequestTimeout  = 12 * time.Second
)

var (
	skillsRegistryBaseURL = "https://skills.sh"
	githubRawBaseURL      = "https://raw.githubusercontent.com"
)

type RegistrySkillItem struct {
	ID       string `json:"id"`
	Source   string `json:"source"`
	SkillID  string `json:"skillId"`
	Name     string `json:"name"`
	Installs int    `json:"installs"`
}

type RegistrySkillDetail struct {
	Source       string `json:"source"`
	SkillID      string `json:"skillId"`
	Name         string `json:"name"`
	Summary      string `json:"summary"`
	Instructions string `json:"instructions"`
	RawMarkdown  string `json:"rawMarkdown"`
	URL          string `json:"url"`
}

func SearchSkillsRegistry(ctx context.Context, query string, limit int) ([]RegistrySkillItem, error) {
	q := strings.TrimSpace(query)
	if q == "" {
		return []RegistrySkillItem{}, nil
	}
	if limit <= 0 {
		limit = 12
	}
	if limit > 30 {
		limit = 30
	}

	endpoint := fmt.Sprintf(
		"%s/api/search?q=%s&limit=%d",
		strings.TrimRight(skillsRegistryBaseURL, "/"),
		url.QueryEscape(q),
		limit,
	)
	body, status, err := fetchRegistryBytes(ctx, endpoint)
	if err != nil {
		return nil, i18n.Errorf("搜索 skills.sh 失败：%w", err)
	}
	if status != http.StatusOK {
		return nil, i18n.Errorf("skills.sh 返回状态 %d", status)
	}

	var payload struct {
		Skills []RegistrySkillItem `json:"skills"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, i18n.Errorf("解析 skills.sh 响应失败：%w", err)
	}

	seen := make(map[string]struct{}, len(payload.Skills))
	items := make([]RegistrySkillItem, 0, len(payload.Skills))
	for _, raw := range payload.Skills {
		source := strings.TrimSpace(raw.Source)
		skillID := strings.TrimSpace(raw.SkillID)
		if source == "" || skillID == "" {
			continue
		}
		key := source + "/" + skillID
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		name := strings.TrimSpace(raw.Name)
		if name == "" {
			name = skillID
		}
		id := strings.TrimSpace(raw.ID)
		if id == "" {
			id = key
		}
		items = append(items, RegistrySkillItem{
			ID:       id,
			Source:   source,
			SkillID:  skillID,
			Name:     name,
			Installs: raw.Installs,
		})
	}
	return items, nil
}

func FetchRegistrySkill(ctx context.Context, source, skillID string) (RegistrySkillDetail, error) {
	sourceParts, err := cleanRegistrySegments(source, true)
	if err != nil {
		return RegistrySkillDetail{}, i18n.Errorf("无效的 Skill 来源：%w", err)
	}
	skillParts, err := cleanRegistrySegments(skillID, false)
	if err != nil {
		return RegistrySkillDetail{}, i18n.Errorf("无效的 Skill 标识：%w", err)
	}

	cleanSource := strings.Join(sourceParts, "/")
	cleanSkillID := skillParts[0]
	rawMarkdown, err := downloadFromSkillsSh(ctx, sourceParts, cleanSkillID)
	if (err != nil || strings.TrimSpace(rawMarkdown) == "") && len(sourceParts) == 2 {
		if fallback := downloadFromGitHubRaw(ctx, sourceParts[0], sourceParts[1], cleanSkillID); strings.TrimSpace(fallback) != "" {
			rawMarkdown = fallback
			err = nil
		}
	}
	if err != nil {
		return RegistrySkillDetail{}, err
	}
	if strings.TrimSpace(rawMarkdown) == "" {
		return RegistrySkillDetail{}, i18n.New("未在该 Skill 包中找到 SKILL.md 说明文档")
	}
	if len(rawMarkdown) > maxSkillMarkdownBytes {
		rawMarkdown = rawMarkdown[:maxSkillMarkdownBytes]
	}

	name, summary, instructions := parseRegistrySkillMarkdown(rawMarkdown, cleanSkillID)
	return RegistrySkillDetail{
		Source:       cleanSource,
		SkillID:      cleanSkillID,
		Name:         name,
		Summary:      summary,
		Instructions: instructions,
		RawMarkdown:  rawMarkdown,
		URL:          strings.TrimRight(skillsRegistryBaseURL, "/") + "/" + cleanSource + "/" + cleanSkillID,
	}, nil
}

func downloadFromSkillsSh(ctx context.Context, sourceParts []string, skillID string) (string, error) {
	escaped := make([]string, 0, len(sourceParts)+1)
	for _, part := range sourceParts {
		escaped = append(escaped, url.PathEscape(part))
	}
	escaped = append(escaped, url.PathEscape(skillID))
	endpoint := strings.TrimRight(skillsRegistryBaseURL, "/") + "/api/download/" + strings.Join(escaped, "/")
	body, status, err := fetchRegistryBytes(ctx, endpoint)
	if err != nil {
		return "", i18n.Errorf("拉取 SKILL.md 失败：%w", err)
	}
	if status != http.StatusOK {
		return "", i18n.Errorf("skills.sh 下载接口返回状态 %d", status)
	}

	var payload struct {
		Files []struct {
			Path     string `json:"path"`
			Contents string `json:"contents"`
		} `json:"files"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", i18n.Errorf("解析 Skill 包内容失败：%w", err)
	}

	var suffixMatch, readmeMatch, anyMarkdown string
	for _, f := range payload.Files {
		p := strings.TrimSpace(f.Path)
		lower := strings.ToLower(p)
		if lower == "skill.md" && strings.TrimSpace(f.Contents) != "" {
			return f.Contents, nil
		}
		if suffixMatch == "" && strings.HasSuffix(lower, "/skill.md") && strings.TrimSpace(f.Contents) != "" {
			suffixMatch = f.Contents
		}
		if readmeMatch == "" && (lower == "readme.md" || strings.HasSuffix(lower, "/readme.md")) && strings.TrimSpace(f.Contents) != "" {
			readmeMatch = f.Contents
		}
		if anyMarkdown == "" && strings.HasSuffix(lower, ".md") && strings.TrimSpace(f.Contents) != "" {
			anyMarkdown = f.Contents
		}
	}
	if suffixMatch != "" {
		return suffixMatch, nil
	}
	if readmeMatch != "" {
		return readmeMatch, nil
	}
	return anyMarkdown, nil
}

func downloadFromGitHubRaw(ctx context.Context, owner, repo, skillID string) string {
	base := strings.TrimRight(githubRawBaseURL, "/")
	candidates := []string{
		fmt.Sprintf("%s/%s/%s/main/skills/%s/SKILL.md", base, url.PathEscape(owner), url.PathEscape(repo), url.PathEscape(skillID)),
		fmt.Sprintf("%s/%s/%s/main/SKILL.md", base, url.PathEscape(owner), url.PathEscape(repo)),
	}
	for _, target := range candidates {
		body, status, err := fetchRegistryBytes(ctx, target)
		if err == nil && status == http.StatusOK && len(strings.TrimSpace(string(body))) > 0 {
			return string(body)
		}
	}
	return ""
}

func cleanRegistrySegments(raw string, allowMultiple bool) ([]string, error) {
	trimmed := strings.Trim(strings.TrimSpace(raw), "/")
	if trimmed == "" || strings.Contains(trimmed, "://") || strings.ContainsAny(trimmed, "\\ \t\r\n?#") {
		return nil, i18n.New("格式非法")
	}
	parts := strings.Split(trimmed, "/")
	if !allowMultiple && len(parts) != 1 {
		return nil, i18n.New("仅允许单段标识")
	}
	for _, part := range parts {
		if part == "" || part == "." || part == ".." {
			return nil, i18n.New("包含非法路径段")
		}
	}
	return parts, nil
}

func fetchRegistryBytes(ctx context.Context, endpoint string) ([]byte, int, error) {
	reqCtx, cancel := context.WithTimeout(ctx, registryRequestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", "Railmark/1.0")
	req.Header.Set("Accept", "application/json, text/markdown, text/plain;q=0.9")
	resp, err := (&http.Client{Timeout: registryRequestTimeout}).Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxRegistryPayloadBytes))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return body, resp.StatusCode, nil
}

func parseRegistrySkillMarkdown(raw, fallbackName string) (name, summary, instructions string) {
	normalized := strings.TrimSpace(strings.ReplaceAll(raw, "\r\n", "\n"))
	name = fallbackName
	body := normalized

	if strings.HasPrefix(normalized, "---\n") {
		if end := strings.Index(normalized[4:], "\n---"); end >= 0 {
			fm := normalized[4 : 4+end]
			rest := normalized[4+end+4:]
			body = strings.TrimSpace(strings.TrimPrefix(rest, "\n"))
			for _, line := range strings.Split(fm, "\n") {
				idx := strings.IndexByte(line, ':')
				if idx <= 0 {
					continue
				}
				key := strings.ToLower(strings.TrimSpace(line[:idx]))
				val := strings.Trim(strings.TrimSpace(line[idx+1:]), "\"'")
				if key == "name" && val != "" {
					name = val
				}
				if (key == "description" || key == "summary") && val != "" {
					summary = val
				}
			}
		}
	}

	if body == "" {
		body = normalized
	}
	if summary == "" {
		for _, line := range strings.Split(body, "\n") {
			t := strings.TrimSpace(line)
			if t == "" || strings.HasPrefix(t, "#") || strings.HasPrefix(t, "```") {
				continue
			}
			runes := []rune(t)
			if len(runes) > 96 {
				summary = string(runes[:96])
			} else {
				summary = t
			}
			break
		}
	}
	return name, summary, body
}
