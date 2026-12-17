package platform

import (
	"context"
	"os"
	"os/exec"
	"testing"
	"time"
)

func TestCancelHelper(t *testing.T) {
	if os.Getenv("RAILMARK_TEST_CHILD") == "1" {
		time.Sleep(time.Minute)
		return
	}
	ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestCancelHelper$")
	cmd.Env = append(os.Environ(), "RAILMARK_TEST_CHILD=1")
	Configure(cmd)
	if err := cmd.Run(); err == nil || ctx.Err() == nil || cmd.ProcessState == nil {
		t.Fatalf("cancellation: %v %v", err, ctx.Err())
	}
}
