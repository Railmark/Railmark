package main

import (
	"testing"

	"github.com/egoist/mygo/i18n"
)

func TestDesktopLanguage(t *testing.T) {
	previous := desktopLanguage
	t.Cleanup(func() { desktopLanguage = previous })
	for _, tc := range []struct {
		preferred []string
		want      string
	}{
		{[]string{"zh-CN"}, "中文"},
		{[]string{"zh-TW", "en"}, "中文"},
		{[]string{"de", "zh-HK"}, "中文"},
		{[]string{"en-GB", "zh"}, "English"},
		{[]string{"ja"}, "English"},
	} {
		desktopLanguage = i18n.Match(tc.preferred, desktopLanguages)
		if got := desktopText("中文", "English"); got != tc.want {
			t.Errorf("%v: got %s, want %s", tc.preferred, got, tc.want)
		}
	}
}
