package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/lib/i18n"
)

const (
	VersionSelect   = "SELECT id, name, state, start_date, release_date, description, sort_order, pinned, health,coalesce(owner_id,0),revision FROM versions"
	DirectorySelect = "SELECT id, project_id, path, remote FROM directories"
	DeliveryColumns = "dir.id, p.id, p.name, dir.path, d.group_name, d.state, d.branch, d.base_branch, d.push_target"
	DeliveryFrom    = " FROM deliveries d JOIN directories dir ON dir.id=d.directory_id JOIN projects p ON p.id=dir.project_id"
)

const RequirementSelect = `SELECT id, COALESCE(version_id,0), issue_key, COALESCE(parent_id, 0), title, category, coalesce((select name from business_lines where id=requirements.business_line_id),direction), state,
    priority, assignee, labels, sort_order, squad_id, workflow_id, background, implementation, scope, acceptance, body_document,
    source_url, updated_at, COALESCE((SELECT text FROM logs
    WHERE requirement_id=requirements.id ORDER BY id DESC LIMIT 1), ''),coalesce(business_line_id,0),coalesce(assignee_actor_id,0),
 coalesce(engineer_id,0),coalesce(product_actor_id,0),coalesce(planned_date,''),coalesce(planned_start_time,''),coalesce(planned_end_time,''),revision FROM requirements`

// The position of each mode is its value in the preferences table.
var VersionSortModes = [...]string{"custom", "created", "name"}

func VersionSortModeName(value int) string {
	if value < 0 || value >= len(VersionSortModes) {
		return VersionSortModes[0]
	}
	return VersionSortModes[value]
}

func ReadVersionSortMode(ctx context.Context, q sqlite.Queryer) (string, error) {
	var value int
	err := q.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key='version_sort_mode'").Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return VersionSortModes[0], nil
	}
	if err != nil {
		return "", err
	}
	return VersionSortModeName(value), nil
}

func ScanVersion(row sqlite.Scanner) (model.Version, error) {
	var v model.Version
	err := row.Scan(&v.ID, &v.Name, &v.State, &v.StartDate, &v.ReleaseDate, &v.Description, &v.SortOrder, &v.Pinned, &v.Health, &v.OwnerID, &v.Revision)
	return v, err
}

func ScanProject(row sqlite.Scanner) (model.Project, error) {
	p := model.Project{Directories: []model.Directory{}}
	err := row.Scan(&p.ID, &p.Name, &p.SortOrder, &p.DefaultGroup, &p.DefaultBaseBranch, &p.BranchPrefix, &p.VerifyCommand)
	return p, err
}

func ScanDirectory(row sqlite.Scanner) (model.Directory, error) {
	var d model.Directory
	err := row.Scan(&d.ID, &d.ProjectID, &d.Path, &d.Remote)
	d.Remote = gitops.SafeRemote(d.Remote)
	return d, err
}

func ScanRequirement(row sqlite.Scanner) (model.Requirement, error) {
	var r model.Requirement
	var labelsJSON string
	err := row.Scan(&r.ID, &r.VersionID, &r.Key, &r.ParentID, &r.Title, &r.Category, &r.Direction, &r.State,
		&r.Priority, &r.Assignee, &labelsJSON, &r.SortOrder, &r.SquadID, &r.WorkflowID, &r.Background, &r.Implementation,
		&r.Scope, &r.Acceptance, &r.BodyDocument, &r.SourceURL, &r.UpdatedAt, &r.LatestLog, &r.BusinessLineID, &r.AssigneeActorID, &r.EngineerID, &r.ProductActorID, &r.PlannedDate, &r.PlannedStartTime, &r.PlannedEndTime, &r.Revision)
	r.Labels = DecodeLabels(labelsJSON)
	return r, err
}

func DecodeLabels(raw string) []string {
	var items []string
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &items)
	}
	if items == nil {
		return []string{}
	}
	return items
}

func deliveryFields(d *model.Delivery) []any {
	return []any{&d.DirectoryID, &d.ProjectID, &d.ProjectName, &d.Path, &d.Group, &d.State, &d.Branch, &d.BaseBranch, &d.PushTarget}
}

func ScanDelivery(row sqlite.Scanner) (model.Delivery, error) {
	d := model.Delivery{Conflicts: []string{}}
	err := row.Scan(deliveryFields(&d)...)
	return d, err
}

func ScanDeliveryForRequirement(row sqlite.Scanner, id *int64) (model.Delivery, error) {
	d := model.Delivery{Conflicts: []string{}}
	err := row.Scan(append([]any{id}, deliveryFields(&d)...)...)
	return d, err
}

func ReadFromDB(ctx context.Context, db *sql.DB) (model.Workspace, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()
	data, err := Read(ctx, tx)
	if err != nil {
		return data, err
	}
	return data, tx.Commit()
}

func Read(ctx context.Context, tx *sql.Tx) (model.Workspace, error) {
	var data model.Workspace
	var err error
	data.Versions, err = sqlite.ReadRows(ctx, tx, ScanVersion, VersionSelect+" ORDER BY state, pinned DESC, sort_order ASC, id DESC")
	if err != nil {
		return data, err
	}
	data.Requirements, err = sqlite.ReadRows(ctx, tx, ScanRequirement, RequirementSelect+" ORDER BY sort_order ASC, id DESC")
	if err != nil {
		return data, err
	}
	data.Projects, err = sqlite.ReadRows(ctx, tx, ScanProject, "SELECT id, name, sort_order, default_group, default_base_branch, branch_prefix, verify_command FROM projects ORDER BY sort_order, id")
	if err != nil {
		return data, err
	}

	directories, err := sqlite.ReadRows(ctx, tx, ScanDirectory, DirectorySelect+" ORDER BY id")
	if err != nil {
		return data, err
	}
	directoriesByProject := make(map[int64][]model.Directory)
	for _, d := range directories {
		directoriesByProject[d.ProjectID] = append(directoriesByProject[d.ProjectID], d)
	}
	for i := range data.Projects {
		data.Projects[i].Directories = append([]model.Directory{}, directoriesByProject[data.Projects[i].ID]...)
	}

	rows, err := tx.QueryContext(ctx, "SELECT d.requirement_id, "+DeliveryColumns+DeliveryFrom+" ORDER BY d.group_name DESC, p.name COLLATE NOCASE, dir.id")
	if err != nil {
		return data, err
	}
	deliveries := make(map[int64][]model.Delivery)
	for rows.Next() {
		var id int64
		d, err := ScanDeliveryForRequirement(rows, &id)
		if err != nil {
			rows.Close()
			return data, err
		}
		deliveries[id] = append(deliveries[id], d)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return data, err
	}
	rows.Close()

	for i := range data.Requirements {
		data.Requirements[i].Projects = append([]model.Delivery{}, deliveries[data.Requirements[i].ID]...)
	}
	AddBranchConflicts(&data)

	err = tx.QueryRowContext(ctx, `SELECT
		COALESCE((SELECT value FROM preferences WHERE key='last_version'), 0),
		COALESCE((SELECT value FROM preferences WHERE key='project_grouping'), 0) = 1`).
		Scan(&data.LastVersionID, &data.ProjectGrouping)
	if err != nil {
		return data, err
	}
	data.VersionSortMode, err = ReadVersionSortMode(ctx, tx)
	return data, err
}

func Directory(ctx context.Context, q sqlite.Queryer, id int64) (model.Directory, error) {
	d, err := ScanDirectory(q.QueryRowContext(ctx, DirectorySelect+" WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return model.Directory{}, i18n.New("本地项目目录已不存在")
	}
	return d, err
}
