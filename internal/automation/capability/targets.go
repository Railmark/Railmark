package capability

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"railmark/internal/automation/capability/contract"
)

// Password is intentionally accepted only in the UI request. Binding.Secret is
// excluded from both the on-disk representation and the display projection.
type Form struct {
	Binding
	Password string `json:"secret,omitempty"`
}
type Command struct {
	Action   string `json:"action"`
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
	Label    string `json:"label"`
	Secret   string `json:"secret"`
	Binding  Form   `json:"binding"`
}
type Snapshot struct {
	Providers []contract.Detection `json:"providers"`
	Bindings  []Binding            `json:"bindings"`
	Activity  []Activity           `json:"activity"`
	Grants    []VisibleGrant       `json:"grants"`
}

type localAccess struct {
	revision int64
	secret   string
	file     os.FileInfo
	binary   string
	// Window identities and test input values exist only during this session.
	config string
}

type executable interface{ Executable() string }

// A database may change contents in place. For a driver we also invalidate
// an in-place replacement or a package update that moves its symlink.
func checkedFile(b Binding, p Provider) (string, os.FileInfo, error) {
	if exe, ok := p.(executable); ok {
		path, e := filepath.EvalSymlinks(exe.Executable())
		if e != nil || !filepath.IsAbs(path) {
			return "", nil, Unavailable
		}
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() {
			return "", nil, Unavailable
		}
		return path, info, nil
	}
	if b.Provider == "sqlite" {
		info, e := os.Lstat(b.Endpoint)
		if e != nil || !info.Mode().IsRegular() {
			return "", nil, Denied
		}
		return "", info, nil
	}
	return "", nil, nil
}

func validLabel(label string) bool {
	return strings.TrimSpace(label) != "" && utf8.RuneCountInString(label) <= 64 && strings.IndexFunc(label, func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) }) < 0
}

func (m *Broker) validate(b Binding) error {
	a, ok := m.providers[b.Provider]
	if !ok || !slices.Contains(a.Capabilities, b.Capability) || !key.MatchString(b.ID) || !validLabel(b.Label) ||
		!slices.Contains([]string{"test", "development", "staging", "production"}, b.Environment) ||
		(ReadFor(b.Capability) != "" && b.Environment != "test") || len(b.Endpoint) > 2048 || b.Endpoint == "" ||
		len(b.Config) > 4096 || len(b.Secret) > 2048 {
		return Invalid
	}
	// Refuse credential-bearing connection strings, even for an unverified binding.
	var config map[string]json.RawMessage
	if Decode([]byte(b.Config), &config) != nil || config == nil {
		return Invalid
	}
	fields := map[string][]string{
		"sqlite":     {"table", "keyColumn", "valueColumn", "template", "parameter"},
		"mysql":      {"database", "user", "table", "keyColumn", "valueColumn", "template", "parameter"},
		"postgres":   {"database", "user", "table", "keyColumn", "valueColumn", "template", "parameter"},
		"ego":        {"view", "selector", "values"},
		"playwright": {"view", "selector", "values"},
		"cua-driver": {"pid", "windowId", "region", "label", "values"},
	}
	for k := range config {
		if !slices.Contains(fields[b.Provider], k) {
			return Invalid
		}
	}
	if strings.ContainsAny(b.Endpoint, "@?#\r\n\x00") {
		return Invalid
	}
	if b.Provider == "sqlite" {
		path, e := filepath.EvalSymlinks(b.Endpoint)
		data, err := filepath.EvalSymlinks(m.data)
		rel, re := filepath.Rel(data, path)
		st, se := os.Stat(path)
		if e != nil || err != nil || !filepath.IsAbs(path) || (re == nil && filepath.IsLocal(rel)) || se != nil || !st.Mode().IsRegular() {
			return Denied
		}
	}
	if b.Secret != "" && b.Provider != "mysql" && b.Provider != "postgres" {
		return Invalid
	}
	return nil
}

func (m *Broker) decode(body string) (Binding, error) {
	var b Binding
	if body == "" || json.Unmarshal([]byte(body), &b) != nil {
		return b, NotBound
	}
	if item, ok := m.access[b.ID]; ok && item.revision == b.Revision {
		b.Secret = item.secret
		if item.config != "" {
			b.Config = item.config
		}
		if item.file != nil {
			path, st, err := checkedFile(b, m.providers[b.Provider].Provider)
			if err != nil || path != item.binary || st == nil || !os.SameFile(st, item.file) ||
				(path != "" && (st.Size() != item.file.Size() || !st.ModTime().Equal(item.file.ModTime()))) {
				b.Verified = false
			}
		}
	} else {
		b.Verified = false
	}
	return b, nil
}

func (m *Broker) binding(ctx context.Context, id string) (Binding, error) {
	var raw string
	if m.db.QueryRowContext(ctx, "SELECT body FROM targets WHERE scope=? AND id=?", m.scope, id).Scan(&raw) != nil {
		return Binding{}, NotBound
	}
	return m.decode(raw)
}

func (m *Broker) Update(ctx context.Context, cmd Command) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	var b Binding
	if cmd.Action == "bind" {
		b = cmd.Binding.Binding
		b.Revision = cmd.Revision
		b.Verified = false
		b.Secret = cmd.Binding.Password
		if e := m.validate(b); e != nil {
			return e
		}
	} else {
		var err error
		b, err = m.binding(ctx, cmd.ID)
		if err != nil || b.Revision != cmd.Revision {
			return Stale
		}
	}
	var verifyErr error
	var verifiedFile os.FileInfo
	var binary string
	old := b.Revision
	switch cmd.Action {
	case "rename":
		if !validLabel(cmd.Label) {
			return Invalid
		}
		b.Label = cmd.Label
	case "verify":
		if cmd.Secret != "" {
			b.Secret = cmd.Secret
		}
		if e := m.validate(b); e != nil {
			return e
		}
		p := m.providers[b.Provider]
		if !p.Available {
			return Unavailable
		}
		binary, verifiedFile, verifyErr = checkedFile(b, p.Provider)
		if verifyErr != nil {
			return verifyErr
		}
		sub, stop := context.WithTimeout(ctx, driverTimeout(b.Provider))
		m.mu.Unlock()
		verifyErr = p.Verify(sub, b)
		if sub.Err() != nil {
			verifyErr = Unavailable
		}
		stop()
		m.mu.Lock()
		b.Verified = verifyErr == nil
	case "bind", "unbind":
	default:
		return Invalid
	}
	if cmd.Action != "rename" {
		b.Revision++
	}
	stored := b
	if b.Provider == "cua-driver" || ReadFor(b.Capability) != "" {
		stored.Config = ""
	}
	bytes, _ := json.Marshal(stored)
	body := string(bytes)
	if cmd.Action == "unbind" {
		body = ""
	}
	query := "UPDATE targets SET revision=?1,body=?2 WHERE scope=?3 AND id=?4 AND revision=?5 AND body<>''"
	if old == 0 && cmd.Action == "bind" {
		query = "INSERT OR IGNORE INTO targets SELECT ?3,?4,?1,?2 WHERE ?5=0"
	}
	res, err := m.db.ExecContext(ctx, query, b.Revision, body, m.scope, b.ID, old)
	if err != nil {
		return Unavailable
	}
	if count, _ := res.RowsAffected(); count != 1 {
		return Stale
	}
	if cmd.Action != "rename" {
		m.revokeTarget(b.ID)
		delete(m.access, b.ID)
		if body != "" && verifyErr == nil {
			m.access[b.ID] = localAccess{revision: b.Revision, secret: b.Secret, file: verifiedFile, binary: binary, config: b.Config}
		}
	}
	if verifyErr != nil {
		return safeError(verifyErr)
	}
	return nil
}

func (m *Broker) Snapshot(ctx context.Context) (Snapshot, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := Snapshot{Providers: m.providers.Detect(), Bindings: []Binding{}, Grants: []VisibleGrant{}}
	rows, err := m.db.QueryContext(ctx, "SELECT body FROM targets WHERE scope=? AND body<>'' ORDER BY id", m.scope)
	if err != nil {
		return out, Unavailable
	}
	for rows.Next() {
		var raw string
		if e := rows.Scan(&raw); e != nil {
			rows.Close()
			return out, Unavailable
		}
		b, e := m.decode(raw)
		if e != nil {
			rows.Close()
			return out, e
		}
		b.Secret, b.Endpoint, b.Config = "", "", ""
		out.Bindings = append(out.Bindings, b)
	}
	if rows.Close() != nil || rows.Err() != nil {
		return out, Unavailable
	}
	out.Activity, err = m.history(ctx)
	if err != nil {
		return out, Unavailable
	}
	for _, g := range m.grants {
		if g.ctx.Err() == nil {
			out.Grants = append(out.Grants, g.visible)
		}
	}
	return out, nil
}
