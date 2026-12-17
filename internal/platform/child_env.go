package platform

import (
	"os"
	"strings"
)

// Keep service credentials out of Git, provider CLIs and their descendants.
func ChildEnv() []string {
	env := os.Environ()
	out := env[:0]
	for _, kv := range env {
		name, _, _ := strings.Cut(kv, "=")
		key := strings.ToUpper(name)
		if strings.Contains(key, "MEM0") || strings.HasPrefix(key, "TOKENSAVE_") {
			continue
		}
		out = append(out, kv)
	}
	return out
}
