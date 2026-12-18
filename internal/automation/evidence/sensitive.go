package evidence

import (
	"regexp"
	"strings"
)

var credential = regexp.MustCompile(`(?i)(-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|eyJ)[a-z0-9_-]{10,}|(?:api[_-]?key|secret|password|access[_-]?token|auth[_-]?token|authorization|token|密码|密钥|访问令牌)["']?\s*[:=：]|bearer\s+\S+|://[^\s/]+:[^\s/]+@)`)

func Sensitive(s string) bool { return credential.MatchString(s) }

// Reject common embedded source, contacts and secrets before sending any
// free text to an optional service. This does not authorize a new endpoint.
var privateText = regexp.MustCompile(`(?i)([\w.+-]+@[\w.-]+\.[a-z]{2,}|\b1[3-9][0-9]{9}\b|\b(?:func|function|class|const|import|package)\s+[a-z_$]|\bselect\b.+\bfrom\b|https?://|=>|</?[a-z][^>]*>)`)

func PrivateText(s string) bool {
	return Sensitive(s) || privateText.MatchString(s) || strings.Contains(s, "```")
}
