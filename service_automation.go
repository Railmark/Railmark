package main

import (
	"context"
	"errors"
	"path/filepath"
	"sync"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
)

type Automation struct {
	desk *Desk
	busy sync.Mutex
}

func (d *Automation) Capabilities() automation.Capabilities {
	return automation.Detect()
}

func directConfigPath() (string, error) {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return "", errors.New("无法读取 Railmark 数据目录")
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
		return nil, err
	}
	return automation.SaveDirectProvider(path, input)
}

func (d *Automation) TestDirectProvider(ctx context.Context, providerID string) (string, error) {
	path, err := directConfigPath()
	if err != nil {
		return "", err
	}
	return automation.TestDirectProvider(ctx, path, providerID)
}

func (d *Automation) DetectBotRunners() []automation.BotRunnerInfo {
	return automation.DetectBotRunners()
}

func (d *Automation) GenerateBotDraft(ctx context.Context, req automation.BotAssistRequest, progress *mygo.Channel[string]) (automation.BotDraft, error) {
	if !d.busy.TryLock() {
		return automation.BotDraft{}, errors.New("已有 AI 任务正在运行")
	}
	defer d.busy.Unlock()
	path, _ := directConfigPath()
	return automation.GenerateBotDraftWithDirect(ctx, req, path, func(value string) {
		if progress != nil {
			_ = progress.Send(value)
		}
	})
}

func (d *Automation) SearchSkillsRegistry(ctx context.Context, query string, limit int) ([]automation.RegistrySkillItem, error) {
	return automation.SearchSkillsRegistry(ctx, query, limit)
}

func (d *Automation) FetchRegistrySkill(ctx context.Context, source, skillID string) (automation.RegistrySkillDetail, error) {
	return automation.FetchRegistrySkill(ctx, source, skillID)
}

func (d *Automation) DefaultProvider(ctx context.Context) (string, error) {
	return d.desk.current().AutomationProvider(ctx)
}

func (d *Automation) SetDefaultProvider(ctx context.Context, provider string) error {
	return d.desk.current().SetAutomationProvider(ctx, provider)
}

func (d *Automation) ReadRequirementDocument(ctx context.Context, provider, source string, progress *mygo.Channel[string]) (automation.Document, error) {
	if !automation.IsDingTalkLink(source) {
		if !d.busy.TryLock() {
			return automation.Document{}, errors.New("已有 CLI 任务正在运行")
		}
		defer d.busy.Unlock()
	}
	return automation.ReadDocument(ctx, provider, source, func(value string) { _ = progress.Send(value) })
}

func (d *Automation) GenerateRequirementDraft(ctx context.Context, provider string, document automation.Document, progress *mygo.Channel[string]) (automation.Draft, error) {
	if !d.busy.TryLock() {
		return automation.Draft{}, errors.New("已有 AI 任务正在运行")
	}
	defer d.busy.Unlock()
	if err := progress.Send("正在整理需求草稿…"); err != nil {
		return automation.Draft{}, err
	}
	path, _ := directConfigPath()
	return automation.GenerateDraftWithDirect(ctx, provider, path, document)
}

func (d *Automation) RunRequirementAutomation(ctx context.Context, requirementID, directoryID int64, group, branch, provider string,
	progress *mygo.Channel[string]) (automation.RunResult, error) {
	if !d.busy.TryLock() {
		return automation.RunResult{}, errors.New("已有 CLI 任务正在运行")
	}
	defer d.busy.Unlock()
	requirement, delivery, err := d.desk.current().AutomationTarget(ctx, requirementID, directoryID, group, branch)
	if err != nil {
		return automation.RunResult{}, err
	}
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return automation.RunResult{}, errors.New("无法读取 Railmark 数据目录")
	}
	task := automation.Task{Title: requirement.Title, Background: requirement.Background, Scope: requirement.Scope,
		Acceptance: requirement.Acceptance, Project: delivery.ProjectName, Directory: delivery.Path, Branch: delivery.Branch, Group: delivery.Group}
	return automation.RunCode(ctx, provider, filepath.Join(dir, "automation"), task, func(value string) { _ = progress.Send(value) })
}

func (d *Automation) OpenAutomationDirectory(name string) error {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return err
	}
	base := filepath.Join(dir, "automation")
	path := filepath.Clean(name)
	if filepath.Dir(path) != base || path != name {
		return errors.New("任务目录不可用")
	}
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil || resolved != path {
		return errors.New("任务目录不可用")
	}
	return mygo.Shell.OpenPath(path)
}
