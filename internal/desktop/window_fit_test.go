package desktop

import (
	"math"
	"testing"

	"github.com/egoist/mygo"
)

func TestWorkAreaDIPs(t *testing.T) {
	for _, test := range []struct {
		width, height int
		scale         float64
	}{
		{1280, 720, 1.25}, {1366, 768, 1.25}, {1366, 768, 1.5}, {1920, 1080, 1.5},
		{1920, 1080, 1.75}, {1920, 1080, 2}, {2560, 1440, 1.5}, {3840, 2160, 2},
	} {
		area := mygo.Rectangle{X: -1600, Y: 48, Width: int(math.Round(float64(test.width) / test.scale)), Height: int(math.Round(float64(test.height)/test.scale)) - 48}
		o := fitOptions(windowOptions("windows"), area)
		if o.MinHeight > area.Height || o.Height > area.Height || o.Width > area.Width || o.MinWidth > area.Width || o.MinHeight > o.Height || o.MinWidth > o.Width || o.UseContentSize {
			t.Fatal(test, o)
		}
		if area.Height >= 850 && o.Height != 820 {
			t.Fatal("DPI applied twice", o)
		}
		for _, before := range []mygo.Rectangle{{X: 2500, Y: -800, Width: 1800, Height: 1300}, {X: -1800, Y: 0, Width: 200, Height: 170}} {
			r := fitBounds(before, area, o)
			if r.X < area.X || r.Y < area.Y || r.X+r.Width > area.X+area.Width || r.Y+r.Height > area.Y+area.Height || r.Width < o.MinWidth || r.Height < o.MinHeight {
				t.Fatal(before, r, area)
			}
			if fitBounds(r, area, o) != r {
				t.Fatal("unstable restore")
			}
		}
		t.Logf("%dx%d %.0f%% area %dx%d frame %dx%d minimum %dx%d", test.width, test.height, 100*test.scale, area.Width, area.Height, o.Width, o.Height, o.MinWidth, o.MinHeight)
	}
}
