package requirement

import (
	"encoding/json"
	"strings"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

var StateLabels = map[string]string{
	"backlog":     "待规划",
	"todo":        "待开始",
	"in_progress": "开发中",
	"in_review":   "待评审",
	"testing":     "测试中",
	"done":        "已完成",
	"canceled":    "已取消",
}

var DeliveryStateLabels = map[string]string{
	"backlog":     "待规划",
	"todo":        "待开始",
	"in_progress": "开发中",
	"in_review":   "待评审",
	"testing":     "待联调",
	"done":        "已完成",
	"canceled":    "已取消",
}

var PriorityLabels = map[string]string{
	"none":   "无优先级",
	"low":    "低",
	"medium": "中",
	"high":   "高",
	"urgent": "紧急",
}

var CategoryLabels = map[string]string{
	"":           "未分类",
	"business":   "业务需求",
	"technical":  "技术项目",
	"fix":        "问题修复",
	"experience": "体验优化",
}

var GroupLabels = map[string]string{
	"frontend": "前端",
	"backend":  "后端",
}

func NormalizeLabels(raw []string) []string {
	seen := make(map[string]bool, len(raw))
	clean := make([]string, 0, min(len(raw), 8))
	for _, item := range raw {
		label := strings.TrimSpace(item)
		if label == "" || seen[label] {
			continue
		}
		seen[label] = true
		clean = append(clean, label)
		if len(clean) == 8 {
			break
		}
	}
	return clean
}

func EncodeLabels(items []string) string {
	clean := NormalizeLabels(items)
	if len(clean) == 0 {
		return "[]"
	}
	b, err := json.Marshal(clean)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func NormalizeRequirement(input *model.SaveRequirementInput) error {
	input.Title = strings.TrimSpace(input.Title)
	input.Direction = strings.TrimSpace(input.Direction)
	input.Assignee = strings.TrimSpace(input.Assignee)
	input.Background = strings.TrimSpace(input.Background)
	input.Implementation = strings.TrimSpace(input.Implementation)
	input.Scope = strings.TrimSpace(input.Scope)
	input.Acceptance = strings.TrimSpace(input.Acceptance)
	input.SourceURL = strings.TrimSpace(input.SourceURL)
	if input.Priority == "" {
		input.Priority = "none"
	}
	input.Labels = NormalizeLabels(input.Labels)

	if input.Title == "" {
		return i18n.New("请填写需求标题")
	}
	if _, ok := CategoryLabels[input.Category]; !ok {
		return i18n.New("请选择有效的需求类型")
	}
	if StateLabels[input.State] == "" {
		return i18n.New("请选择有效的需求状态")
	}
	if PriorityLabels[input.Priority] == "" {
		return i18n.New("请选择有效的优先级")
	}
	if input.SourceURL != "" && !model.URLAllowed(input.SourceURL) {
		return i18n.New("原始链接需要是有效的 HTTP 或 HTTPS 地址")
	}
	for i := range input.Projects {
		link := &input.Projects[i]
		if GroupLabels[link.Group] == "" || DeliveryStateLabels[link.State] == "" {
			return i18n.New("请选择有效的项目分组和进度")
		}
		link.Branch = model.LocalBranchName(link.Branch)
		link.BaseBranch = strings.TrimSpace(link.BaseBranch)
		link.PushTarget = strings.TrimSpace(link.PushTarget)
	}
	return nil
}
