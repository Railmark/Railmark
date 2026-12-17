package evidence

import "regexp"

var credential = regexp.MustCompile(`(?i)(-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|eyJ)[a-z0-9_-]{10,}|(?:api[_-]?key|secret|password|access[_-]?token|auth[_-]?token|authorization|token)["']?\s*[:=]|bearer\s+\S+|://[^\s/]+:[^\s/]+@)`)

func Sensitive(s string) bool { return credential.MatchString(s) }
