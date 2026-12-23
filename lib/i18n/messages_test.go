package i18n

import (
	"errors"
	"os"
	"testing"
)

func TestGoLocale(t *testing.T) {
	previous := Chinese()
	t.Cleanup(func() { SetChinese(previous) })
	const path = "/repo/用户-{0}-%s"
	const externalText = "任务目录不可用"
	external := errors.New(externalText)
	cause := &os.PathError{Op: "open", Path: path, Err: external}
	provider := Errorf("Claude API 调用失败：%w", cause)
	err := Errorf("%s：%w", path, provider)
	dynamic := Errorf("云端授权核验失败（%d）", 503)

	SetChinese(true)
	if got := Display(dynamic).Error(); got != "云端授权核验失败（503）" {
		t.Errorf("Chinese dynamic error: %q", got)
	}
	canonical := path + "：Claude API 调用失败：" + cause.Error()
	if got := Display(err).Error(); got != canonical {
		t.Errorf("Chinese nested error: %q", got)
	}

	SetChinese(false)
	if got := Display(dynamic).Error(); got != "Cloud authorization verification failed (503)" {
		t.Errorf("English dynamic error: %q", got)
	}
	if got := Text("本地检出 %s，需求绑定 %s", path, "{0}"); got != "Checked out "+path+", issue branch {0}" {
		t.Errorf("Shared catalog interpolation: %q", got)
	}
	if got := Display(external); got != external {
		t.Errorf("Unmarked external error changed: %q", got)
	}
	if got := ErrorText(external); got != externalText {
		t.Errorf("Unmarked external diagnostic changed: %q", got)
	}
	localized := Display(err)
	if got := localized.Error(); got != path+": Claude API call failed: "+cause.Error() {
		t.Errorf("English nested error: %q", got)
	}
	var unwrapped *os.PathError
	if !errors.Is(localized, err) || !errors.Is(localized, external) || !errors.As(localized, &unwrapped) || unwrapped != cause || errors.Unwrap(provider) != cause {
		t.Errorf("Localized error lost its original cause: %v", localized)
	}
	if got := err.Error(); got != canonical {
		t.Errorf("Canonical error changed with locale: %q", got)
	}

	SetChinese(true)
	if got := Display(err).Error(); got != canonical {
		t.Errorf("Switching back did not restore Chinese: %q", got)
	}
}
