package document

import (
	"railmark/internal/testcli"

	"path/filepath"
	"testing"
)

func TestDocumentLinkRead(t *testing.T) {
	for _, link := range []string{
		"https://alidocs.dingtalk.com/i/nodes/abc123",
		"https://org-alidocs.dingtalk.com/document/edit?dentryKey=abc123",
	} {
		if _, err := dingTalkURL(link); err != nil {
			t.Errorf("expected document link: %v", err)
		}
	}
	for _, link := range []string{
		"https://alidocs.dingtalk.com.example.org/i/nodes/abc123",
		"https://org-alidocs.dingtalk.com:8443/i/nodes/abc123",
		"https://alidocs.dingtalk.com/i/nodes/../files",
		"https://person@alidocs.dingtalk.com/i/nodes/abc123",
	} {
		if _, err := dingTalkURL(link); err == nil {
			t.Errorf("accepted %s", link)
		}
	}
	source := "https://alidocs.dingtalk.com/i/nodes/abc123"
	doc, err := decodeDocument([]byte(`{"ok":true,"data":{"contractVersion":"doc.content.v1","complete":true,"content":{"success":true,"title":"需求示例","markdown":"# 背景\n说明"}}}`), source)
	if err != nil || doc.Title != "需求示例" || doc.Markdown != "# 背景\n说明" || doc.SourceURL != source {
		t.Fatalf("document = %+v, %v", doc, err)
	}
	if _, err := decodeDocument([]byte(`{"ok":true,"data":{"complete":false,"content":{"markdown":"partial"}}}`), source); err == nil {
		t.Fatal("accepted incomplete document")
	}
}

func TestReadDocumentUsesDWSWithoutShellInterpolation(t *testing.T) {
	bin := t.TempDir()
	dws := `#!/bin/sh
set -eu
[ "$DWS_NO_UPDATE_CHECK" = 1 ]
[ "$#" -eq 6 ]
[ "$1" = doc ] && [ "$2" = +fetch ] && [ "$3" = --node ]
[ "$4" = 'https://alidocs.dingtalk.com/i/nodes/abc123?from=railmark&space=test' ]
[ "$5" = --format ] && [ "$6" = json ]
printf '%s' '{"ok":true,"data":{"complete":true,"content":{"title":"示例","markdown":"正文"}}}'
`
	if err := testcli.Write(filepath.Join(bin, "dws"), []byte(dws)); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	testcli.Home(t, t.TempDir())
	url := "https://alidocs.dingtalk.com/i/nodes/abc123?from=railmark&space=test"
	doc, err := ReadDocument(t.Context(), "codex", url, nil)
	if err != nil || doc.Markdown != "正文" || doc.SourceURL != url || doc.Via != "dws" {
		t.Fatalf("document = %+v, %v", doc, err)
	}
}
