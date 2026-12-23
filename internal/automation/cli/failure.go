package cli

import (
	"context"
	"strings"

	"railmark/lib/i18n"
)

// Classify locally. Provider logs can contain prompts, tokens and signed URLs.
func ProviderFailure(ctx context.Context, name string, stderr []byte) error {
	if ctx.Err() != nil {
		return operationError(ctx, i18n.Errorf("%s 调用", name))
	}
	log := strings.ToLower(string(stderr))
	has := func(parts ...string) bool {
		for _, part := range parts {
			if strings.Contains(log, part) {
				return true
			}
		}
		return false
	}
	var reason string
	switch {
	case has("429 too many requests", "status 429", "http 429", "rate limit", "quota exceeded"):
		reason = "请求受限，请检查额度或稍后重试"
	case has("401 unauthorized", "not logged in", "authentication failed", "invalid_api_key", "token expired"):
		reason = "认证失败，请检查 CLI 登录状态"
	case has("model_not_found", "unsupported model", "model is not supported"):
		reason = "模型不可用，请检查模型设置"
	case has("timed out", "timeout", "deadline exceeded"):
		reason = "连接或响应超时，请检查网络和代理后重试"
	case has("reconnecting", "connection refused", "connection reset", "stream disconnected", "failed to connect", "no such host"):
		reason = "网络连接中断，请检查网络和代理后重试"
	case has("unknown flag", "unexpected argument", "flag provided but not defined"):
		reason = "参数不兼容，请检查 CLI 版本"
	default:
		reason = "执行失败，未取得有效结果，请检查 CLI 配置后重试"
	}
	return i18n.Errorf("%s %s", name, i18n.Label(reason))
}
