package desktop

import (
	"testing"

	"railmark/internal/railmark"
)

func TestCurrentVersionID(t *testing.T) {
	versions := []railmark.Version{{ID: 3}, {ID: 7}}
	for _, c := range []struct {
		name string
		data railmark.Workspace
		want int64
	}{
		{"no versions", railmark.Workspace{}, 0},
		{"saved last version gone", railmark.Workspace{LastVersionID: 5}, 0},
		{"saved last version exists", railmark.Workspace{Versions: versions, LastVersionID: 7}, 7},
		{"no saved last version", railmark.Workspace{Versions: versions}, 3},
		{"saved last version deleted", railmark.Workspace{Versions: versions, LastVersionID: 5}, 3},
	} {
		if got := currentVersionID(c.data); got != c.want {
			t.Errorf("%s: got %d, want %d", c.name, got, c.want)
		}
	}
}
