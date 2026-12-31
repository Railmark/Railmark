package main

import (
	"bytes"
	"image/png"
	"testing"
)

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
