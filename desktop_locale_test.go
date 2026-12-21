package main

import "testing"

func TestDesktopLanguage(t *testing.T) {
	previous := desktopChinese.Load()
	t.Cleanup(func() { desktopChinese.Store(previous) })
	for _, tc := range []struct {
		preferred []string
		want      string
	}{
		{[]string{"zh-CN"}, "中文"},
		{[]string{"zh-TW", "en"}, "中文"},
		{[]string{"de", "zh-HK"}, "English"},
		{[]string{"en-GB", "zh"}, "English"},
		{[]string{"ja"}, "English"},
		{nil, "English"},
	} {
		desktopChinese.Store(primaryChinese(tc.preferred))
		if got := desktopText("中文", "English"); got != tc.want {
			t.Errorf("%v: got %s, want %s", tc.preferred, got, tc.want)
		}
	}
}
