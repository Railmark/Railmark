package desktop

import (
	"testing"
)

func TestResolveAppIconVariant(t *testing.T) {
	cases := []struct {
		mode   string
		isDark bool
		want   string
	}{
		{"", true, "dark"},
		{"", false, "dark"},
		{"dark", true, "dark"},
		{"dark", false, "dark"},
		{"light", true, "light"},
		{"light", false, "light"},
		{"system", true, "dark"},
		{"system", false, "light"},
	}
	for _, tc := range cases {
		if got := resolveAppIconVariant(tc.mode, tc.isDark); got != tc.want {
			t.Fatalf("resolveAppIconVariant(%q, %v) = %q; want %q", tc.mode, tc.isDark, got, tc.want)
		}
	}
}
