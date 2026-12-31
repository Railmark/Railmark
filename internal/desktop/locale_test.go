package desktop

import (
	"testing"

	"railmark/lib/i18n"
)

func TestDesktopLanguage(t *testing.T) {
	previous := i18n.Chinese()
	t.Cleanup(func() { i18n.SetChinese(previous) })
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
		tag := "en"
		if primaryChinese(tc.preferred) {
			tag = tc.preferred[0]
		}
		UpdateLanguage(tag)
		if got := Text("中文", "English"); got != tc.want {
			t.Errorf("%v: got %s, want %s", tc.preferred, got, tc.want)
		}
	}
}
