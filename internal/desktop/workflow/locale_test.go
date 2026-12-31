package workflow

import (
	"testing"

	"railmark/internal/desktop"
	"railmark/lib/i18n"
)

func TestDesktopLocaleSwitchLocalizesBoundResponses(t *testing.T) {
	previous := i18n.Chinese()
	t.Cleanup(func() { i18n.SetChinese(previous) })
	for _, tc := range []struct{ locale, error, reason string }{
		{"zh-Hans", "无效的界面语言", "非法副本标识"},
		{"en", "Invalid interface language", "Invalid copy ID"},
		{"zh-Hant", "无效的界面语言", "非法副本标识"},
	} {
		desktop.UpdateLanguage(tc.locale)
		_, err := (&desktop.Desk{}).SetLanguagePreference("not-a-preference")
		if err == nil || err.Error() != tc.error {
			t.Errorf("%s: unexpected language preference error: %v", tc.locale, err)
		}
		probes := (&Automation{}).LocalWorkflowArtifactStatuses([]string{"not-a-copy"})
		if len(probes) != 1 || probes[0].State != ArtifactInvalid || probes[0].Reason != tc.reason {
			t.Errorf("%s: unexpected artifact status: %#v", tc.locale, probes)
		}
	}
}
