package pi

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"time"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/internal/platform"
	"railmark/lib/i18n"
)

var modelID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.:/@+\[\]-]*$`)

func arguments(model, thinking string) ([]string, error) {
	args := []string{"--mode", "rpc", "--no-session", "--no-tools", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-context-files"}
	if model != "" {
		if !modelID.MatchString(model) || !cli.ModelName.MatchString(model) {
			return nil, i18n.New("Pi 模型必须使用 provider/model 格式")
		}
		args = append(args, "--model", model)
	}
	if thinking != "" && thinking != "default" {
		if !slices.Contains([]string{"off", "low", "medium", "high", "xhigh"}, thinking) {
			return nil, i18n.New("Pi 思考等级无效")
		}
		args = append(args, "--thinking", thinking)
	}
	return args, nil
}

func Run(ctx context.Context, binary, dir, model, thinking, prompt string, files agent.Files) ([]byte, error) {
	home, _ := os.UserHomeDir()
	return RunWithEnv(ctx, binary, dir, model, thinking, prompt, files, cli.CLIEnv(home))
}

// RunWithEnv accepts only a host-constructed environment, never task input.
func RunWithEnv(ctx context.Context, binary, dir, model, thinking, prompt string, files agent.Files, env []string) ([]byte, error) {
	args, err := arguments(model, thinking)
	if err != nil {
		return nil, err
	}
	processCtx, kill := context.WithCancel(context.WithoutCancel(ctx))
	defer kill()
	cmd := exec.CommandContext(processCtx, binary, args...)
	cmd.Env, cmd.Dir = env, dir
	platform.Configure(cmd)
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, i18n.New("Pi 启动失败，请检查本机安装")
	}
	agent.Started(ctx)
	// Always reap the RPC process, including when it stops responding to abort.
	defer func() { input.Close(); kill(); cmd.Wait() }()
	ctx, stop := context.WithCancel(ctx)
	go func() { <-ctx.Done(); _ = input.(*os.File).SetWriteDeadline(time.Now().Add(80 * time.Millisecond)) }()
	defer stop()
	lines := make(chan []byte)
	go func() {
		defer close(lines)
		scanner := bufio.NewScanner(output)
		scanner.Buffer(make([]byte, 64<<10), cli.MaxOutput)
		for scanner.Scan() {
			select {
			case lines <- slices.Clone(scanner.Bytes()):
			case <-ctx.Done():
				return
			}
		}
	}()
	return exchange(ctx, input, lines, files.Prompt(prompt), files)
}

func exchange(ctx context.Context, input io.Writer, lines <-chan []byte, prompt string, files agent.Files) ([]byte, error) {
	write := json.NewEncoder(input)
	send := func(action, text string) error {
		return write.Encode(map[string]string{"type": action, "message": text})
	}
	if err := send("prompt", prompt); err != nil {
		return nil, err
	}
	state := stream{pending: make(map[string][]chan<- error)}
	commands, closeControl := agent.OpenControl(ctx)
	defer func() { closeControl() }()
	turns := 0
	for {
		select {
		case <-ctx.Done():
			_ = write.Encode(map[string]string{"type": "abort"})
			return nil, ctx.Err()
		case command := <-commands:
			if err := send(command.Action, command.Text); err != nil {
				return nil, err
			}
			if command.Reply != nil {
				state.pending[command.Action] = append(state.pending[command.Action], command.Reply)
			}
		case line, ok := <-lines:
			if !ok {
				return nil, i18n.New("Pi 进程已退出或输出超限，请重试本轮")
			}
			done, err := state.consume(ctx, line)
			if err != nil {
				return nil, err
			}
			if !done {
				continue
			}
			closeControl()
			closeControl = func() {}
			text := strings.TrimSpace(state.text.String())
			if text == "" {
				return nil, i18n.New("Pi 未返回正文")
			}
			next, err := files.Next(ctx, text)
			if err != nil {
				return nil, err
			}
			if next == "" {
				return []byte(text), nil
			}
			turns++
			if turns >= 32 {
				return nil, i18n.New("Pi 文件工具调用超过轮次上限")
			}
			state = stream{pending: state.pending, turn: state.turn}
			if err := send("prompt", next); err != nil {
				return nil, err
			}
			commands, closeControl = agent.OpenControl(ctx)
		}
	}
}
