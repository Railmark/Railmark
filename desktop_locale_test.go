package main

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
		updateDesktopLanguage(tag)
		if got := desktopText("中文", "English"); got != tc.want {
			t.Errorf("%v: got %s, want %s", tc.preferred, got, tc.want)
		}
	}
}

func TestDesktopLocaleSwitchLocalizesBoundResponses(t *testing.T) {
	previous := i18n.Chinese()
	t.Cleanup(func() { i18n.SetChinese(previous) })
	for _, tc := range []struct{ locale, error, reason string }{
		{"zh-Hans", "无效的界面语言", "非法副本标识"},
		{"en", "Invalid interface language", "Invalid copy ID"},
		{"zh-Hant", "无效的界面语言", "非法副本标识"},
	} {
		updateDesktopLanguage(tc.locale)
		_, err := (&Desk{}).SetLanguagePreference("not-a-preference")
		if err == nil || err.Error() != tc.error {
			t.Errorf("%s: unexpected language preference error: %v", tc.locale, err)
		}
		probes := (&Automation{}).LocalWorkflowArtifactStatuses([]string{"not-a-copy"})
		if len(probes) != 1 || probes[0].State != ArtifactInvalid || probes[0].Reason != tc.reason {
			t.Errorf("%s: unexpected artifact status: %#v", tc.locale, probes)
		}
	}
}
