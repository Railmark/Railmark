package requirement

import (
	"context"
	"path/filepath"
	"testing"

	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
)

func TestRequirementDocumentRevision(t *testing.T) {
	ctx := context.Background()
	db, err := sqlite.Open(filepath.Join(t.TempDir(), "workspace.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	input := model.SaveRequirementInput{
		Title: "Document", Category: "business", State: "backlog", Priority: "medium", Background: "Text",
		BodyDocument: `{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Text"}]}]}`,
	}
	id, err := Save(ctx, db, input)
	if err != nil {
		t.Fatal(err)
	}
	read := func() model.Requirement {
		t.Helper()
		row, err := workspace.ScanRequirement(db.QueryRowContext(ctx, workspace.RequirementSelect+" WHERE id=?", id))
		if err != nil {
			t.Fatal(err)
		}
		return row
	}
	row := read()
	if row.BodyDocument != input.BodyDocument {
		t.Fatal("missing document after insert")
	}
	input.ID, input.Revision = id, row.Revision
	input.BodyDocument = `{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","marks":[{"type":"bold"}],"text":"Text"}]}]}`
	if _, err := Save(ctx, db, input); err != nil {
		t.Fatal(err)
	}
	updated := read()
	if updated.BodyDocument != input.BodyDocument || updated.Revision <= row.Revision || updated.Background != row.Background {
		t.Fatal("formatting was not saved as a new revision")
	}
	if _, err := Save(ctx, db, input); err == nil {
		t.Fatal("stale revision accepted")
	}
	input.BodyDocument, input.Revision, input.Priority = "", updated.Revision, "high"
	if _, err := Save(ctx, db, input); err != nil {
		t.Fatal(err)
	}
	if read().BodyDocument != updated.BodyDocument {
		t.Fatal("legacy update lost formatting")
	}
}
