package cli

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"railmark/internal/platform"
	"railmark/lib/i18n"
)

const MaxOutput = 4 << 20

// Finder launches have a short PATH. Retain the user's PATH and add common CLI locations.
func CLIEnv(home string) []string {
	paths := []string{}
	for _, path := range filepath.SplitList(os.Getenv("PATH")) {
		if filepath.IsAbs(path) {
			paths = append(paths, path)
		}
	}
	paths = append(paths, extraPaths(home)...)
	return WithEnv(platform.ChildEnv(), "PATH", strings.Join(paths, string(os.PathListSeparator)))
}

func WithEnv(env []string, key, value string) []string {
	for i, entry := range env {
		if name, _, _ := strings.Cut(entry, "="); envKey(name, key) {
			env[i] = key + "=" + value
			return env
		}
	}
	return append(env, key+"="+value)
}

func OperationError(ctx context.Context, action string, args ...any) error {
	if len(args) > 0 {
		return operationError(ctx, i18n.Errorf(action, args...))
	}
	return operationError(ctx, i18n.Label(action))
}

func operationError(ctx context.Context, action any) error {
	if errors.Is(ctx.Err(), context.Canceled) {
		return i18n.Errorf("已取消%s", action)
	}
	return i18n.Errorf("%s超时，请重试", action)
}

type boundedOutput struct {
	bytes.Buffer
	limit     int
	truncated bool
}

func (out *boundedOutput) Write(p []byte) (int, error) {
	if len(p) > out.limit-out.Len() {
		out.truncated = true
	}
	_, _ = out.Buffer.Write(p[:min(len(p), out.limit-out.Len())])
	return len(p), nil
}

func Command(ctx context.Context, path, dir string, env []string, stdin io.Reader, args ...string) ([]byte, error) {
	// CLI stderr can contain configuration values, signed URLs or document snippets.
	return run(ctx, path, dir, env, stdin, io.Discard, args...)
}

// CommandWithStderr keeps the last few KB of stderr so callers can classify a failure.
// Callers must not show the raw text to users.
func CommandWithStderr(ctx context.Context, path, dir string, env []string, stdin io.Reader, args ...string) ([]byte, []byte, error) {
	stderr := &tailOutput{limit: 4 << 10}
	out, err := run(ctx, path, dir, env, stdin, stderr, args...)
	return out, stderr.Bytes(), err
}

type tailOutput struct {
	bytes.Buffer
	limit int
}

func (out *tailOutput) Write(p []byte) (int, error) {
	_, _ = out.Buffer.Write(p)
	if extra := out.Len() - out.limit; extra > 0 {
		out.Next(extra)
	}
	return len(p), nil
}

func run(ctx context.Context, path, dir string, env []string, stdin io.Reader, stderr io.Writer, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Dir, cmd.Env, cmd.Stdin = dir, env, stdin
	platform.Configure(cmd)
	out := &boundedOutput{limit: MaxOutput}
	cmd.Stdout = out
	cmd.Stderr = stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return out.Bytes(), err
	}
	if out.truncated {
		return nil, i18n.New("CLI 输出超过大小限制")
	}
	return out.Bytes(), nil
}
