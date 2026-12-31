package workflow

import (
	"context"
	"path/filepath"
	"sync"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
	"railmark/internal/desktop"
	"railmark/internal/desktop/capabilities"
	"railmark/internal/desktop/dispatch"
	"railmark/internal/desktop/git"
	"railmark/lib/i18n"
)

type Automation struct {
	desk         *desktop.Desk
	git          *git.Guard
	busy         sync.RWMutex
	agents       agentRegistry
	capabilities capabilities.Host
	dispatch     dispatch.Service
}

// New shares the Git binding and cancellation state with the GitOps bridge.
func New(repos *git.GitOps) *Automation {
	return &Automation{
		desk:         repos.Desk,
		git:          &repos.Guard,
		capabilities: capabilities.New(repos.Desk, &repos.Guard),
		dispatch:     dispatch.New(repos.Desk, &repos.Guard),
	}
}

func (d *Automation) Capabilities() automation.Capabilities {
	return automation.Detect()
}

func directConfigPath() (string, error) {
	dir, err := desktop.DataDir()
	if err != nil {
		return "", i18n.New("无法读取 Railmark 数据目录")
	}
	return filepath.Join(dir, "ai-providers.json"), nil
}

func (d *Automation) DirectProviders() []automation.DirectProviderStatus {
	path, err := directConfigPath()
	if err != nil {
		return nil
	}
	return automation.DirectProviders(path)
}

func (d *Automation) SaveDirectProvider(input automation.DirectProviderInput) ([]automation.DirectProviderStatus, error) {
	path, err := directConfigPath()
	if err != nil {
		return nil, i18n.Display(err)
	}
	return i18n.Result(automation.SaveDirectProvider(path, input))
}

func (d *Automation) TestDirectProvider(ctx context.Context, providerID string) (string, error) {
	path, err := directConfigPath()
	if err != nil {
		return "", i18n.Display(err)
	}
	return i18n.Result(automation.TestDirectProvider(ctx, path, providerID))
}

func (d *Automation) DetectBotRunners() []automation.BotRunnerInfo {
	return automation.DetectBotRunners()
}

func (d *Automation) GenerateBotDraft(ctx context.Context, req automation.BotAssistRequest, progress *mygo.Channel[string]) (automation.BotDraft, error) {
	if !d.busy.TryLock() {
		return automation.BotDraft{}, i18n.Display(i18n.New("已有 AI 任务正在运行"))
	}
	defer d.busy.Unlock()
	path, _ := directConfigPath()
	return i18n.Result(automation.GenerateBotDraftWithDirect(ctx, req, path, func(value string) {
		if progress != nil {
			_ = progress.Send(value)
		}
	}))
}

func (d *Automation) DefaultProvider(ctx context.Context) (string, error) {
	return i18n.Result(d.desk.Spaces.Current().AutomationProvider(ctx))
}

func (d *Automation) SetDefaultProvider(ctx context.Context, provider string) error {
	return i18n.Display(d.desk.Spaces.Current().SetAutomationProvider(ctx, provider))
}

func (d *Automation) ReadRequirementDocument(ctx context.Context, provider, source string, progress *mygo.Channel[string]) (automation.Document, error) {
	if !automation.IsDingTalkLink(source) {
		if !d.busy.TryLock() {
			return automation.Document{}, i18n.Display(i18n.New("已有 CLI 任务正在运行"))
		}
		defer d.busy.Unlock()
	}
	return i18n.Result(automation.ReadDocument(ctx, provider, source, func(value string) { _ = progress.Send(value) }))
}

func (d *Automation) GenerateRequirementDraft(ctx context.Context, provider string, document automation.Document, progress *mygo.Channel[string]) (automation.Draft, error) {
	if !d.busy.TryLock() {
		return automation.Draft{}, i18n.Display(i18n.New("已有 AI 任务正在运行"))
	}
	defer d.busy.Unlock()
	if err := progress.Send(i18n.Text("正在整理需求草稿…")); err != nil {
		return automation.Draft{}, i18n.Display(err)
	}
	path, _ := directConfigPath()
	return i18n.Result(automation.GenerateDraftWithDirect(ctx, provider, path, document))
}

func (d *Automation) RunRequirementAutomation(ctx context.Context, requirementID, directoryID int64, group, branch, provider string,
	progress *mygo.Channel[string]) (automation.RunResult, error) {
	if !d.busy.TryLock() {
		return automation.RunResult{}, i18n.Display(i18n.New("已有 CLI 任务正在运行"))
	}
	defer d.busy.Unlock()
	return i18n.Result(d.runCode(ctx, requirementID, directoryID, group, branch, provider, func(value string) { _ = progress.Send(value) }))
}

func (d *Automation) OpenAutomationDirectory(name string) error {
	resolved, err := d.resolveAutomationDirectory(name)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(mygo.Shell.OpenPath(resolved))
}

func (d *Automation) LocalWorkflowArtifacts(artifacts []string) []string {
	out := []string{}
	seen := make(map[string]bool, len(artifacts))
	for _, id := range artifacts {
		if len(out) >= 64 || seen[id] || !isSafeArtifactID(id) {
			continue
		}
		seen[id] = true
		if _, err := d.resolveAutomationDirectory(id); err != nil {
			continue
		}
		out = append(out, id)
	}
	return out
}
