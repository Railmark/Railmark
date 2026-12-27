package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"time"

	"railmark/lib/i18n"
)

// Keep task data off the process command line. agy runs in an empty directory,
// never in the checkout. Only a successful final result can become an artifact.
func Antigravity(ctx context.Context, binary, dir, model, prompt, schema string) ([]byte, error) {
	if model != "" && !ModelName.MatchString(model) {
		return nil, i18n.New("模型名称格式无效")
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	args := []string{"--no-server", "--sandbox", "--disable-slash-commands", "--input-format", "stream-json", "--output-format", "stream-json", "--json-schema", schema}
	if model != "" {
		args = append(args, "--model", model)
	}
	input, _ := json.Marshal(map[string]any{"event": "user", "message": map[string]string{"content": prompt}})
	home, _ := os.UserHomeDir()
	stream := cliStream{ctx: ctx, provider: "antigravity", model: model}
	diag, err := CommandLines(ctx, binary, dir, CLIEnv(home), bytes.NewReader(append(input, '\n')), stream.consume, append(args, "--print", "")...)
	if err != nil {
		return nil, ProviderFailure(ctx, "Antigravity", diag)
	}
	return agyResult(stream.final)
}

func agyResult(out []byte) ([]byte, error) {
	var envelope struct {
		Event  string
		Result struct {
			Status, Response, Error string
			Structured              json.RawMessage `json:"structured_output"`
		}
	}
	line := bytes.TrimSpace(out)
	line = line[bytes.LastIndexByte(line, '\n')+1:]
	invalid := i18n.New("Antigravity 未返回有效的结构化结果，请重试当前节点")
	if json.Unmarshal(line, &envelope) != nil || envelope.Event != "result" {
		return nil, invalid
	}
	r := envelope.Result
	if r.Status != "SUCCESS" || r.Error != "" {
		return nil, ProviderFailure(context.Background(), "Antigravity", []byte(r.Error))
	}
	data := bytes.TrimSpace(r.Structured)
	if len(data) == 0 || bytes.Equal(data, []byte("null")) {
		data = bytes.TrimSpace([]byte(r.Response))
		// Older runners occasionally concatenate two identical objects.
		if !json.Valid(data) {
			var first json.RawMessage
			if json.NewDecoder(bytes.NewReader(data)).Decode(&first) != nil || !bytes.Equal(first, bytes.TrimSpace(data[len(first):])) {
				return nil, invalid
			}
			data = first
		}
	}
	if len(data) == 0 || data[0] != '{' {
		return nil, invalid
	}
	return data, nil
}
