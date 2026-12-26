package railmark

import (
	"regexp"
	"strconv"
	"strings"
)

var collabEvidenceNumber = regexp.MustCompile(`(?m)^\[([0-9]+)\][ \t]*`)

func completeCollabEvidence(note string, targets int) bool {
	const prefix = "人工核验依据（未计入自动实测）\n"
	value, ok := strings.CutPrefix(note, prefix)
	value = strings.TrimSpace(value)
	if !ok || value == "" {
		return false
	}
	if targets <= 1 {
		return true
	}
	blocks := collabEvidenceNumber.FindAllStringSubmatchIndex(value, -1)
	if len(blocks) != targets || blocks[0][0] != 0 {
		return false
	}
	for i, block := range blocks {
		end := len(value)
		if i+1 < len(blocks) {
			end = blocks[i+1][0]
		}
		if value[block[2]:block[3]] != strconv.Itoa(i+1) || strings.TrimSpace(value[block[1]:end]) == "" {
			return false
		}
	}
	return true
}
