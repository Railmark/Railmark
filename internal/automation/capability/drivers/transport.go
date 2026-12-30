package drivers

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"time"

	"railmark/internal/platform"
)

// A private, bounded stdio process per session. The executable and command line
// are always chosen by the adapter, never supplied by a tool or model.
type pipe struct {
	input  io.WriteCloser
	reader *os.File
	output *bufio.Scanner
	stop   context.CancelFunc
	exited chan struct{}
	dir    string
}

func startPipe(bin, dir string, env []string, args ...string) (*pipe, error) {
	ctx, stop := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Dir, cmd.Env = dir, env
	platform.Configure(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		stop()
		return nil, unavailable
	}
	// Own the read descriptor. A process may exit immediately after sending
	// its final reply and Wait must not close the pipe before it is drained.
	out, w, err := os.Pipe()
	if err != nil {
		in.Close()
		stop()
		return nil, unavailable
	}
	cmd.Stdout = w
	err = cmd.Start()
	w.Close()
	if err != nil {
		in.Close()
		out.Close()
		stop()
		return nil, unavailable
	}
	scanner := bufio.NewScanner(out)
	scanner.Buffer(make([]byte, 2048), 2<<20)
	p := &pipe{in, out, scanner, stop, make(chan struct{}), dir}
	go func() { _ = cmd.Wait(); close(p.exited) }()
	return p, nil
}

func (p *pipe) close() {
	if p == nil {
		return
	}
	_ = p.input.Close()
	select {
	case <-p.exited:
	case <-time.After(350 * time.Millisecond):
		p.stop()
		<-p.exited
	}
	p.stop()
	_ = p.reader.Close()
	_ = os.RemoveAll(p.dir)
}

func (p *pipe) exchange(ctx context.Context, req, resp any) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	done := context.AfterFunc(ctx, func() { p.stop(); p.reader.Close() })
	defer done()
	if err := json.NewEncoder(p.input).Encode(req); err != nil {
		return failure
	}
	if resp == nil {
		return nil
	}
	if !p.output.Scan() || json.Unmarshal(p.output.Bytes(), resp) != nil {
		return failure
	}
	return ctx.Err()
}
