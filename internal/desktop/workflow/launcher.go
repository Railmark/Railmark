package workflow

import (
	"context"
	"runtime"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
	"railmark/lib/i18n"
)

func (d *Automation) LauncherEnvironment() automation.LauncherEnvironment {
	return automation.DetectLauncherEnvironment()
}

func (d *Automation) InstallLauncherTool(ctx context.Context, toolID string, progress *mygo.Channel[automation.LauncherInstallEvent]) (automation.LauncherToolStatus, error) {
	emit := func(ev automation.LauncherInstallEvent) {
		if progress != nil {
			_ = progress.Send(ev)
		}
	}
	return i18n.Result(automation.InstallLauncherTool(ctx, toolID, emit))
}

func (d *Automation) CancelLauncherInstall(toolID string) {
	automation.CancelLauncherInstall(toolID)
}

func (d *Automation) OpenLauncherExternal(target string) error {
	url, err := automation.LauncherExternalURL(target, runtime.GOOS)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(mygo.Shell.OpenExternal(url))
}
