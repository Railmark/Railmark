package drivers

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// A macOS app launched by Launch Services retains its own Accessibility identity.
// Never proxy a capability through the operator's normal, unbounded daemon.
type privateDaemon struct {
	binary, dir, socket string
	pid                 int
}

// Launch Services can take longer than a plain CLI version probe on macOS.
func (p provider) timeout(normal time.Duration) time.Duration {
	// Verification and the first read each start a clean browser. Navigation,
	// requests and user input still have their own shorter deadlines.
	if p == "playwright" {
		return 45 * time.Second
	}
	if runtime.GOOS == "darwin" && (p == "cua-driver" || p == "ego") {
		return 30 * time.Second
	}
	return normal
}

func (d *privateDaemon) close() {
	defer os.RemoveAll(d.dir)
	if d.pid < 1 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, d.binary, "stop", "--socket", d.socket, "--expected-pid", strconv.Itoa(d.pid))
	cmd.Env = runtimeEnv()
	_ = cmd.Run()
}

const driverTail = "/Contents/MacOS/cua-driver"

func driverApplication(bin string) bool {
	exe, err := filepath.EvalSymlinks(bin)
	return runtime.GOOS == "darwin" && err == nil && strings.HasSuffix(exe, "/CuaDriver.app"+driverTail)
}

func startPrivateDaemon(ctx context.Context, bin, path string) (*privateDaemon, error) {
	if runtime.GOOS != "darwin" {
		return nil, nil
	}
	binary, err := filepath.EvalSymlinks(bin)
	if err != nil {
		return nil, unavailable
	}
	if !driverApplication(binary) {
		return nil, nil
	}
	app := strings.TrimSuffix(binary, driverTail)
	// Darwin limits the address of a Unix-domain socket to 104 bytes.
	dir, err := os.MkdirTemp("/private/tmp", "railmark-cua-")
	if err != nil {
		return nil, unavailable
	}
	d := &privateDaemon{binary: binary, dir: dir, socket: filepath.Join(dir, "driver.sock")}
	pidFile := filepath.Join(dir, "driver.pid")
	launcher := exec.CommandContext(ctx, "/usr/bin/open", "-n", "-g", app, "--args", "serve", "--socket", d.socket,
		"--pid-file", pidFile, "--no-overlay", "--no-automation-prompts", "--permission-mode", "bounded",
		"--capability-manifest", path, "--approve-capability-manifest")
	launcher.Env = runtimeEnv()
	if launcher.Run() != nil {
		d.close()
		return nil, unavailable
	}
	tick := time.NewTicker(35 * time.Millisecond)
	defer tick.Stop()
	for {
		if raw, e := os.ReadFile(pidFile); e == nil {
			d.pid, _ = strconv.Atoi(strings.TrimSpace(string(raw)))
		}
		st, e := os.Lstat(d.socket)
		if d.pid > 0 && e == nil && st.Mode()&os.ModeSocket != 0 && st.Mode().Perm()&0077 == 0 {
			return d, nil
		}
		select {
		case <-ctx.Done():
			d.close()
			return nil, unavailable
		case <-tick.C:
		}
	}
}
