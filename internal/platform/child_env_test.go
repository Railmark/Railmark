package platform

import (
	"strings"
	"testing"
)

func TestServiceSecrets(t *testing.T) {
	for _, key := range []string{"MEM0_API_KEY", "railmark_mem0_token", "TOKENSAVE_CLOUD_KEY"} {
		t.Setenv(key, "private-synthetic-value")
	}
	t.Setenv("RAILMARK_PRESERVE", "yes")
	env := strings.Join(ChildEnv(), "\n")
	if strings.Contains(env, "private-synthetic-value") || !strings.Contains(env, "RAILMARK_PRESERVE=yes") {
		t.Fatal("unsafe environment")
	}
}
