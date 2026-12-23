package main

import (
	"context"
	"testing"
	"time"
)

func TestProductionWorkflowEndpointIsPinnedWithoutEnvironment(t *testing.T) {
	t.Setenv("MYGO_ENV", "production")
	t.Setenv("NEXT_PUBLIC_SUPABASE_URL", "https://renderer.invalid")
	t.Setenv("RAILMARK_SUPABASE_URL", "http://127.0.0.1:9999")
	old := deploymentSupabaseURL
	t.Cleanup(func() { deploymentSupabaseURL = old })
	deploymentSupabaseURL = "https://deployment.example"
	if _, err := validateCloudEndpoint(deploymentSupabaseURL); err != nil {
		t.Fatal(err)
	}
	for _, endpoint := range []string{"https://renderer.invalid", "http://127.0.0.1:9999"} {
		if _, err := validateCloudEndpoint(endpoint); err == nil {
			t.Fatal("accepted untrusted production origin")
		}
	}
	deploymentSupabaseURL = ""
	if _, err := validateCloudEndpoint("https://renderer.invalid"); err == nil {
		t.Fatal("missing build pin accepted")
	}
}

func TestCloudGrantHardExpiryWhileRefreshBlocked(t *testing.T) {
	deadline := time.Now().Add(150 * time.Millisecond)
	started := make(chan struct{})
	release := make(chan struct{})
	ctx, stop := watchCloudGrant(t.Context(), cloudAuthResult{Deadline: deadline}, func(context.Context) (cloudAuthResult, error) {
		close(started)
		<-release
		return cloudAuthResult{Deadline: time.Now().Add(time.Hour)}, nil
	})
	defer func() { close(release); stop() }()
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("refresh did not start")
	}
	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
		t.Fatal("blocked refresh kept the task authorized")
	}
}
