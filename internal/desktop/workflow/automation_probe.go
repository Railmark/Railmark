package workflow

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"railmark/internal/automation/store"
	"railmark/internal/desktop"
	"railmark/lib/i18n"
)

// ArtifactProbeState represents the fail-closed local probe result for an artifact.
const (
	ArtifactMissing     = "missing"
	ArtifactPresent     = "present"
	ArtifactInvalid     = "invalid"
	ArtifactUnavailable = "unavailable"
)

// ArtifactProbe describes the verified local state of a workflow delivery copy.
type ArtifactProbe struct {
	Artifact string `json:"artifact"`
	State    string `json:"state"`
	Reason   string `json:"reason,omitempty"`
}

type localReceiptMeta struct {
	Target string `json:"Target"`
	Base   string `json:"Base"`
	Digest string `json:"Digest"`
}

func isValidHexDigest(s string) bool {
	if len(s) != 64 {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

func isValidGitOID(s string) bool {
	if len(s) != 40 && len(s) != 64 {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

func probeLocalReceipt(dataDir, id string) (string, string) {
	raw, err := store.ReadReceipt(dataDir, id)
	if errors.Is(err, store.Unsafe) || errors.Is(err, os.ErrNotExist) {
		return ArtifactInvalid, i18n.Text("本机副本凭据无效或丢失")
	}
	if err != nil {
		return ArtifactUnavailable, i18n.Text("无法读取本机副本凭据")
	}
	var meta localReceiptMeta
	if json.Unmarshal(raw, &meta) != nil || strings.TrimSpace(meta.Target) == "" || !isValidGitOID(meta.Base) || !isValidHexDigest(meta.Digest) {
		return ArtifactInvalid, i18n.Text("本机副本凭据格式无效或字段缺失")
	}
	return ArtifactPresent, ""
}

// A surviving receipt is evidence of local loss, not a foreign-device copy.
// Never turn a permission or storage error into a remote acceptance path.
func probeAbsentCopy(data, id string) ArtifactProbe {
	_, err := store.ReadReceipt(data, id)
	switch {
	case errors.Is(err, os.ErrNotExist):
		return ArtifactProbe{Artifact: id, State: ArtifactMissing}
	case err == nil || errors.Is(err, store.Unsafe):
		return ArtifactProbe{Artifact: id, State: ArtifactInvalid, Reason: i18n.Text("本机交付凭据存在或异常，但独立副本已丢失")}
	default:
		return ArtifactProbe{Artifact: id, State: ArtifactUnavailable, Reason: i18n.Text("无法核对本机交付凭据")}
	}
}

// LocalWorkflowArtifactStatuses probes each artifact ID inside the trusted
// automation root and returns structured states distinguishing missing, present,
// invalid, and unavailable copies.
func (d *Automation) LocalWorkflowArtifactStatuses(artifacts []string) []ArtifactProbe {
	out := make([]ArtifactProbe, 0, min(len(artifacts), 64))
	seen := make(map[string]bool, len(artifacts))
	dataDir, dataErr := desktop.TrustedDataDir(d.desk)
	var realBase, rootState string
	var rootExists bool
	if dataErr == nil {
		realBase, rootExists, rootState, _ = resolveTrustedRoot(dataDir)
	}
	for _, id := range artifacts {
		if len(out) >= 64 || seen[id] {
			continue
		}
		seen[id] = true
		if !isSafeArtifactID(id) {
			out = append(out, ArtifactProbe{Artifact: id, State: ArtifactInvalid, Reason: i18n.Text("非法副本标识")})
			continue
		}
		if dataErr != nil {
			out = append(out, ArtifactProbe{Artifact: id, State: ArtifactUnavailable, Reason: i18n.Text("无法访问桌面数据目录")})
			continue
		}
		if rootState == ArtifactInvalid {
			out = append(out, ArtifactProbe{Artifact: id, State: ArtifactInvalid, Reason: i18n.Text("automation 根目录异常（符号链接或非目录）")})
			continue
		}
		if rootState == ArtifactUnavailable {
			out = append(out, ArtifactProbe{Artifact: id, State: ArtifactUnavailable, Reason: i18n.Text("automation 根目录不可访问")})
			continue
		}
		if !rootExists {
			out = append(out, probeAbsentCopy(dataDir, id))
			continue
		}
		_, entryState, entryReason := probeEntryDir(filepath.Join(dataDir, "automation"), realBase, id)
		if entryState == ArtifactMissing {
			out = append(out, probeAbsentCopy(dataDir, id))
			continue
		}
		if entryState != ArtifactPresent {
			out = append(out, ArtifactProbe{Artifact: id, State: entryState, Reason: i18n.Text(entryReason)})
			continue
		}
		rState, rReason := probeLocalReceipt(dataDir, id)
		if rState != ArtifactPresent {
			out = append(out, ArtifactProbe{Artifact: id, State: rState, Reason: rReason})
			continue
		}
		out = append(out, ArtifactProbe{Artifact: id, State: ArtifactPresent})
	}
	return out
}
