package automation

import (
	"context"
	"io"

	"railmark/internal/automation/bot"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
	"railmark/internal/automation/document"
	"railmark/internal/automation/launcher"
	"railmark/internal/automation/workspace"
)

type (
	Provider             = cli.Provider
	Capabilities         = cli.Capabilities
	DirectProviderInput  = direct.DirectProviderInput
	DirectProviderStatus = direct.DirectProviderStatus
	BotAssistRequest     = bot.BotAssistRequest
	BotDraft             = bot.BotDraft
	BotRunnerInfo        = bot.BotRunnerInfo
	RegistrySkillItem    = bot.RegistrySkillItem
	RegistrySkillDetail  = bot.RegistrySkillDetail
	Document             = document.Document
	Draft                = document.Draft
	Task                 = workspace.Task
	Change               = workspace.Change
	RunResult            = workspace.RunResult
	LauncherToolStatus   = launcher.LauncherToolStatus
	LauncherEnvironment  = launcher.LauncherEnvironment
	LauncherInstallEvent = launcher.LauncherInstallEvent
)

func Detect() Capabilities {
	return cli.Detect()
}

func DirectProviders(configPath string) []DirectProviderStatus {
	return direct.LoadStatuses(configPath)
}

func SaveDirectProvider(configPath string, input DirectProviderInput) ([]DirectProviderStatus, error) {
	return direct.SaveProvider(configPath, input)
}

func TestDirectProvider(ctx context.Context, configPath, providerID string) (string, error) {
	return direct.TestConnection(ctx, configPath, providerID)
}

func DetectBotRunners() []BotRunnerInfo {
	return bot.DetectBotRunners()
}

func GenerateBotDraft(ctx context.Context, req BotAssistRequest, report func(string)) (BotDraft, error) {
	return bot.GenerateBotDraft(ctx, req, report)
}

func GenerateBotDraftWithDirect(ctx context.Context, req BotAssistRequest, directConfigPath string, report func(string)) (BotDraft, error) {
	return bot.GenerateBotDraftWithDirect(ctx, req, directConfigPath, report)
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

func GenerateDraftWithDirect(ctx context.Context, provider, directConfigPath string, doc Document) (Draft, error) {
	return document.GenerateDraftWithDirect(ctx, provider, directConfigPath, doc)
}

func RunCode(ctx context.Context, provider, location string, task Task, progress func(string)) (RunResult, error) {
	return workspace.RunCode(ctx, provider, location, task, progress)
}

func ServeFiles(dir string, in io.Reader, out io.Writer) error {
	return workspace.ServeFiles(dir, in, out)
}

func DetectLauncherEnvironment() LauncherEnvironment {
	return launcher.DetectEnvironment()
}

func InstallLauncherTool(ctx context.Context, toolID string, emit func(LauncherInstallEvent)) (LauncherToolStatus, error) {
	return launcher.InstallTool(ctx, toolID, emit)
}

func CancelLauncherInstall(toolID string) {
	launcher.CancelInstall(toolID)
}

func LauncherExternalURL(target, goOS string) (string, error) {
	return launcher.ExternalTargetURL(target, goOS)
}
