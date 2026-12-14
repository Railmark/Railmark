package automation

import (
	"context"
	"io"

	"railmark/internal/automation/bot"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/document"
	"railmark/internal/automation/workspace"
)

type (
	Provider            = cli.Provider
	Capabilities        = cli.Capabilities
	BotAssistRequest    = bot.BotAssistRequest
	BotDraft            = bot.BotDraft
	BotRunnerInfo       = bot.BotRunnerInfo
	RegistrySkillItem   = bot.RegistrySkillItem
	RegistrySkillDetail = bot.RegistrySkillDetail
	Document            = document.Document
	Draft               = document.Draft
	Task                = workspace.Task
	Change              = workspace.Change
	RunResult           = workspace.RunResult
)

func Detect() Capabilities {
	return cli.Detect()
}

func DetectBotRunners() []BotRunnerInfo {
	return bot.DetectBotRunners()
}

func GenerateBotDraft(ctx context.Context, req BotAssistRequest, report func(string)) (BotDraft, error) {
	return bot.GenerateBotDraft(ctx, req, report)
}

func SearchSkillsRegistry(ctx context.Context, query string, limit int) ([]RegistrySkillItem, error) {
	return bot.SearchSkillsRegistry(ctx, query, limit)
}

func FetchRegistrySkill(ctx context.Context, source, skillID string) (RegistrySkillDetail, error) {
	return bot.FetchRegistrySkill(ctx, source, skillID)
}

func IsDingTalkLink(source string) bool {
	return document.IsDingTalkLink(source)
}

func ReadDocument(ctx context.Context, provider, source string, progress func(string)) (Document, error) {
	return document.ReadDocument(ctx, provider, source, progress)
}

func GenerateDraft(ctx context.Context, provider string, doc Document) (Draft, error) {
	return document.GenerateDraft(ctx, provider, doc)
}

func RunCode(ctx context.Context, provider, location string, task Task, progress func(string)) (RunResult, error) {
	return workspace.RunCode(ctx, provider, location, task, progress)
}

func ServeFiles(dir string, in io.Reader, out io.Writer) error {
	return workspace.ServeFiles(dir, in, out)
}
