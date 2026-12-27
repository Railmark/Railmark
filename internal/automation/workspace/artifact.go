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
	"strings"

	"railmark/internal/automation/evidence"
	"railmark/internal/automation/store"
	"railmark/lib/i18n"
)

type WorkOrder struct {
	AllowExisting                                    bool
	Thinking                                         string
	SignedRevision                                   int64
	Target, Previous, Model, Context, Implementation string
	Shared                                           bool
}

type receipt struct {
	Target, Base, Digest string
}

type fileDelta struct {
	Change
	Body string
}

var staleArtifact = i18n.New("副本、源分支或交付依据已变化，请重新生成副本")

func inspect(ctx context.Context, copy *deliveryCopy, base string) ([]fileDelta, string, error) {
	head, err := copyGit(ctx, copy, "rev-parse", "HEAD")
	if err != nil || strings.TrimSpace(head) != base {
		return nil, "", staleArtifact
	}
	status, err := copyGit(ctx, copy, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
	if err != nil {
		return nil, "", staleArtifact
	}
	changes, more := changesFromStatus(status)
	if more {
		return nil, "", i18n.New("没有可核对的修改或超过 60 个文件")
	}
	if len(changes) == 0 {
		return nil, fmt.Sprintf("%x", sha256.Sum256([]byte("existing:"+base))), nil
	}
	root := copy.root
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
			return nil, "", i18n.New("副本含不支持的文件状态")
		}
		files = append(files, fileDelta{c, body})
	}
	raw, _ := json.Marshal(files)
	return files, fmt.Sprintf("%x", sha256.Sum256(raw)), nil
}

func (w WorkOrder) seal(ctx context.Context, location string, copy *deliveryCopy, r *RunResult) error {
	if r.Directory == "" {
		return i18n.New("未产生文件变更，不能作为交付")
	}
	id := filepath.Base(r.Directory)
	if !store.Artifact(id) || copy.root.Name() != r.Directory {
		return staleArtifact
	}
	files, digest, err := inspect(ctx, copy, r.BaseCommit)
	if err != nil {
		return err
	}
	var changes []Change
	for _, f := range files {
		changes = append(changes, f.Change)
	}
	if len(files) == 0 {
		if !w.AllowExisting || !r.Existing || len(r.Changes) != 0 || w.Previous != "" {
			return i18n.New("未产生文件变更，不能作为交付")
		}
	} else if r.Existing || !reflect.DeepEqual(changes, r.Changes) {
		return staleArtifact
	}
	data, _ := json.Marshal(receipt{w.Target, r.BaseCommit, digest})
	if copy.check() != nil || store.WriteReceipt(filepath.Dir(location), id, data) != nil {
		return i18n.New("无法保存交付凭据")
	}
	r.Artifact = id
	r.Digest = digest
	return nil
}

func (w WorkOrder) load(ctx context.Context, location, base string) ([]fileDelta, string, error) {
	copy, err := openCopy(location, w.Previous, false)
	if err != nil {
		return nil, "", err
	}
	defer copy.close(true)
	raw, err := store.ReadReceipt(filepath.Dir(location), w.Previous)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, store.Unsafe) {
			return nil, "", i18n.New("[ARTIFACT_INVALID] 本机凭据丢失或失效")
		}
		return nil, "", i18n.New("无法读取本机副本凭据")
	}
	var r receipt
	if json.Unmarshal(raw, &r) != nil {
		return nil, "", i18n.New("[ARTIFACT_INVALID] 本机凭据已损坏")
	}
	if r.Target != w.Target || r.Base != base {
		return nil, "", i18n.New("[ARTIFACT_TARGET_CHANGED] 基准分支或仓库目标已变化")
	}
	files, digest, err := inspect(ctx, copy, base)
	if err != nil && (errors.Is(err, os.ErrPermission) || ctx.Err() != nil) {
		return nil, "", i18n.New("无法访问本机副本，请检查权限后重试")
	}
	if err != nil || digest != r.Digest {
		return nil, "", i18n.New("[ARTIFACT_INVALID] 本机副本与交付凭据不符")
	}
	return files, digest, nil
}

// Reapply only measured text changes to a new, clean clone. Never reuse the
// previous checkout's Git configuration, ignored files or dependency tree.
func apply(root *os.Root, files []fileDelta) error {
	var err error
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

func (w WorkOrder) restore(ctx context.Context, location string, root *os.Root, base string) error {
	files, _, err := w.load(ctx, location, base)
	if err != nil {
		return err
	}
	return apply(root, files)
}

type Verification struct {
	Existing   bool         `json:"existing,omitempty"`
	DiffDigest string       `json:"diffDigest,omitempty"`
	Runs       []TestRun    `json:"runs,omitempty"`
	Scope      *ChangeScope `json:"scope,omitempty"`
	Artifact   string       `json:"artifact"`
	Digest     string       `json:"digest"`
	Base       string       `json:"base"`
	Status     string       `json:"status"`
	Report     string       `json:"report"`
	Diff       string       `json:"diff"`
}

func Verify(ctx context.Context, location string, task Task, test bool) (Verification, error) {
	var result Verification
	w := task.Workflow
	if w == nil {
		return result, staleArtifact
	}
	copy, base, err := checkout(ctx, location, task)
	if err != nil {
		return result, err
	}
	defer copy.close(false)
	files, digest, err := w.load(ctx, location, base)
	if err != nil {
		return result, err
	}
	if err = apply(copy.root, files); err != nil {
		return result, err
	}
	result = Verification{Artifact: w.Previous, Digest: digest, Base: base, Status: "manual"}
	for _, file := range files {
		if file.Status == "??" || file.Status == "A" {
			if _, err = copyGit(ctx, copy, "--literal-pathspecs", "add", "-N", "--", file.Path); err != nil {
				return Verification{}, staleArtifact
			}
		}
	}
	diff, err := copyGit(ctx, copy, "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "HEAD", "--")
	if err != nil || (diff == "") != (len(files) == 0) {
		return Verification{}, staleArtifact
	}
	result.Existing = len(files) == 0
	result.DiffDigest = fmt.Sprintf("%x", sha256.Sum256([]byte(diff)))
	result.Scope = measureScope(files, diff)
	switch {
	case evidence.Sensitive(diff):
		result.Diff = "变更含疑似凭据，已隐藏，请在副本中复核"
	case len(diff) > 32<<10:
		result.Diff = "变更超过 32 KiB，请在副本中复核"
	default:
		result.Diff = diff
	}
	if _, err := copyGit(ctx, copy, "diff", "--check", "HEAD", "--"); err != nil {
		result.Status = "failed"
		result.Report = "git diff --check 未通过，请检查冲突标记或空白错误"
	} else if test {
		var localLog func([]byte)
		log := verificationLog{data: filepath.Dir(location), id: w.Previous}
		if w.Shared {
			localLog = log.append
		}
		if result.Existing {
			files, err = existingTests(ctx, copy)
			if err != nil {
				return Verification{}, err
			}
		}
		if len(files) == 0 {
			result.Report = "基准分支无可用的隔离测试，请人工核验"
		} else {
			result.Status, result.Report = verifyRootPackages(withRuns(ctx, &result.Runs), copy.root, files, localLog)
		}
		if log.err != nil {
			result.Report += "；本机诊断日志保存失败"
		}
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
