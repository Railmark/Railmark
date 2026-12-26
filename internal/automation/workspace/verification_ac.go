package workspace

import (
	"regexp"
	"slices"
	"strings"
)

var (
	goAC       = regexp.MustCompile(`^Test(AC[1-9][0-9]{0,5}(?:V[1-9][0-9]{0,5})?)(?:$|[\s_:/A-Z-])`)
	nodeAC     = regexp.MustCompile(`^ok [0-9]+ - (?:\[(AC[1-9][0-9]{0,5}(?:V[1-9][0-9]{0,5})?)\]|(AC[1-9][0-9]{0,5}(?:V[1-9][0-9]{0,5})?))(?:$|[\s_:/A-Z-])`)
	skippedTAP = regexp.MustCompile(`(?i)#\s*(skip|todo)\b`)
)

// Only bounded, canonical AC identifiers can leave the local verifier.
type passedACs []string

func (cases *passedACs) add(pattern *regexp.Regexp, line string) {
	if len(*cases) >= 32 {
		return
	}
	match := pattern.FindStringSubmatch(line)
	if match == nil {
		return
	}
	id := strings.Join(match[1:], "")
	if !slices.Contains(*cases, id) {
		*cases = append(*cases, id)
	}
}

func (cases passedACs) summary(classification string) string {
	if len(cases) == 0 {
		return classification
	}
	return classification + " · " + strings.Join(cases, ",")
}

func sharedNodeReport(raw []byte) string {
	var cases passedACs
	for line := range strings.SplitSeq(string(raw), "\n") {
		if !skippedTAP.MatchString(line) {
			cases.add(nodeAC, line)
		}
	}
	return cases.summary("NODE_TEST_PASSED · Node 行为测试通过")
}
