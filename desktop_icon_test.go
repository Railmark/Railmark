package main

import (
	"bytes"
	"image/png"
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

func TestEmbeddedAppIconsDecode1024(t *testing.T) {
	for name, raw := range map[string][]byte{"dark": darkAppIconPNG, "light": lightAppIconPNG, "tray": trayIcon} {
		cfg, err := png.DecodeConfig(bytes.NewReader(raw))
		if err != nil {
			t.Fatalf("decode %s icon: %v", name, err)
		}
		want := 1024
		if name == "tray" {
			want = 32
		}
		if cfg.Width != want || cfg.Height != want {
			t.Fatalf("%s icon dimensions = %dx%d; want %dx%d", name, cfg.Width, cfg.Height, want, want)
		}
	}
}
