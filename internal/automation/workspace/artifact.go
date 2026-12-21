package workspace

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"

	"railmark/internal/automation/evidence"
)

type WorkOrder struct {
	Target, Previous, Model, Context, Implementation string
}

type receipt struct {
	Target, Base, Digest string
}

type fileDelta struct {
	Change
	Body string
}

var artifactName = regexp.MustCompile("^[0-9]{8}-[0-9]+$")
var staleArtifact = errors.New("副本、源分支或交付依据已变化，请重新生成副本")

func receiptPath(location, id string) string {
	return filepath.Join(filepath.Dir(location), "workflow-receipts", id+".json")
}

func inspect(ctx context.Context, dir, base string) ([]fileDelta, string, error) {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil || real != dir {
		return nil, "", staleArtifact
	}
	head, err := repositoryGit(ctx, dir, "rev-parse", "HEAD")
	if err != nil || strings.TrimSpace(head) != base {
		return nil, "", staleArtifact
	}
	status, err := repositoryGit(ctx, dir, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
	if err != nil {
		return nil, "", staleArtifact
	}
	changes, more := changesFromStatus(status)
	if more || len(changes) == 0 {
		return nil, "", errors.New("没有可核对的修改或超过 60 个文件")
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, "", err
	}
	defer root.Close()
	var files []fileDelta
	for _, c := range changes {
		if err := workspacePath(root, c.Path, c.Status == "D"); err != nil {
			return nil, "", err
		}
		var body string
		switch c.Status {
		case "D":
			if _, err := root.Lstat(c.Path); !os.IsNotExist(err) {
				return nil, "", staleArtifact
			}
		case "M", "??", "A":
			body, err = readSource(root, c.Path)
			if err != nil {
				return nil, "", err
			}
		default:
			return nil, "", errors.New("副本含不支持的文件状态")
		}
		files = append(files, fileDelta{c, body})
	}
	raw, _ := json.Marshal(files)
	return files, fmt.Sprintf("%x", sha256.Sum256(raw)), nil
}

func (w WorkOrder) seal(ctx context.Context, location string, r *RunResult) error {
	if r.Directory == "" {
		return errors.New("未产生文件变更，不能作为交付")
	}
	id := filepath.Base(r.Directory)
	if !artifactName.MatchString(id) {
		return staleArtifact
	}
	files, digest, err := inspect(ctx, r.Directory, r.BaseCommit)
	if err != nil {
		return err
	}
	var changes []Change
	for _, f := range files {
		changes = append(changes, f.Change)
	}
	if !reflect.DeepEqual(changes, r.Changes) {
		return staleArtifact
	}
	file := receiptPath(location, id)
	if err = os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		return err
	}
	data, _ := json.Marshal(receipt{w.Target, r.BaseCommit, digest})
	out, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	_, err = out.Write(data)
	closeErr := out.Close()
	if err != nil || closeErr != nil {
		return errors.New("无法保存交付凭据")
	}
	r.Artifact = id
	r.Digest = digest
	return nil
}

func (w WorkOrder) load(ctx context.Context, location, base string) ([]fileDelta, string, error) {
	if !artifactName.MatchString(w.Previous) {
		return nil, "", staleArtifact
	}
	raw, err := os.ReadFile(receiptPath(location, w.Previous))
	var r receipt
	if err != nil || json.Unmarshal(raw, &r) != nil || r.Target != w.Target || r.Base != base {
		return nil, "", staleArtifact
	}
	files, digest, err := inspect(ctx, filepath.Join(location, w.Previous), base)
	if err != nil || digest != r.Digest {
		return nil, "", staleArtifact
	}
	return files, digest, nil
}

// Reapply only measured text changes to a new, clean clone. Never reuse the
// previous checkout's Git configuration, ignored files or dependency tree.
func apply(dir string, files []fileDelta) error {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	for _, f := range files {
		if err = workspacePath(root, f.Path, true); err != nil {
			return err
		}
		if f.Status == "D" {
			err = root.Remove(f.Path)
		} else {
			if err = root.MkdirAll(path.Dir(f.Path), 0700); err == nil {
				err = root.WriteFile(f.Path, []byte(f.Body), 0600)
			}
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (w WorkOrder) restore(ctx context.Context, location, dir, base string) error {
	files, _, err := w.load(ctx, location, base)
	if err != nil {
		return err
	}
	return apply(dir, files)
}

type Verification struct {
	Artifact string `json:"artifact"`
	Digest   string `json:"digest"`
	Base     string `json:"base"`
	Status   string `json:"status"`
	Report   string `json:"report"`
	Diff     string `json:"diff"`
}

func Verify(ctx context.Context, location string, task Task, test bool) (Verification, error) {
	var result Verification
	w := task.Workflow
	if w == nil {
		return result, staleArtifact
	}
	dir, base, err := checkout(ctx, location, task)
	if err != nil {
		return result, err
	}
	defer os.RemoveAll(dir)
	files, digest, err := w.load(ctx, location, base)
	if err != nil {
		return result, err
	}
	if err = apply(dir, files); err != nil {
		return result, err
	}
	result = Verification{Artifact: w.Previous, Digest: digest, Base: base, Status: "manual"}
	for _, file := range files {
		if file.Status == "??" || file.Status == "A" {
			if _, err = repositoryGit(ctx, dir, "--literal-pathspecs", "add", "-N", "--", file.Path); err != nil {
				return Verification{}, staleArtifact
			}
		}
	}
	diff, err := repositoryGit(ctx, dir, "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "HEAD", "--")
	if err != nil || diff == "" {
		return Verification{}, staleArtifact
	}
	switch {
	case evidence.Sensitive(diff):
		result.Diff = "变更含疑似凭据，已隐藏，请在副本中复核"
	case len(diff) > 32<<10:
		result.Diff = "变更超过 32 KiB，请在副本中复核"
	default:
		result.Diff = diff
	}
	if _, err := repositoryGit(ctx, dir, "diff", "--check", "HEAD", "--"); err != nil {
		result.Status = "failed"
		result.Report = "git diff --check 未通过，请检查冲突标记或空白错误"
	} else if test {
		result.Status, result.Report = verifyPackages(ctx, dir, files)
	} else {
		result.Report = "git diff --check 通过，尚未执行行为测试"
	}
	if err := task.checkBase(ctx, base); err != nil {
		return Verification{}, err
	}
	if _, _, err = w.load(ctx, location, base); err != nil {
		return Verification{}, err
	}
	return result, nil
}
