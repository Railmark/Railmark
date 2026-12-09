package railmark

import (
	"context"
	"database/sql"
	"errors"
)

const versionSelect = "SELECT id, name, state, start_date, release_date, description, sort_order, pinned, health FROM versions"
const directorySelect = "SELECT id, project_id, path, remote FROM directories"

func scanVersion(row scanner) (Version, error) {
	var v Version
	err := row.Scan(&v.ID, &v.Name, &v.State, &v.StartDate, &v.ReleaseDate, &v.Description, &v.SortOrder, &v.Pinned, &v.Health)
	return v, err
}

func scanProject(row scanner) (Project, error) {
	p := Project{Directories: []Directory{}}
	err := row.Scan(&p.ID, &p.Name, &p.SortOrder, &p.DefaultGroup, &p.DefaultBaseBranch, &p.BranchPrefix, &p.VerifyCommand)
	return p, err
}

func scanDirectory(row scanner) (Directory, error) {
	var d Directory
	err := row.Scan(&d.ID, &d.ProjectID, &d.Path, &d.Remote)
	return d, err
}

func (s *Store) Workspace(ctx context.Context) (Workspace, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Workspace{}, err
	}
	defer tx.Rollback()
	data, err := readWorkspace(ctx, tx)
	if err != nil {
		return data, err
	}
	return data, tx.Commit()
}

func readWorkspace(ctx context.Context, tx *sql.Tx) (Workspace, error) {
	var data Workspace
	var err error
	data.Versions, err = readRows(ctx, tx, scanVersion, versionSelect+" ORDER BY state, pinned DESC, sort_order ASC, id DESC")
	if err != nil {
		return data, err
	}
	data.Requirements, err = readRows(ctx, tx, scanRequirement, requirementSelect+" ORDER BY sort_order ASC, id DESC")
	if err != nil {
		return data, err
	}
	data.Projects, err = readRows(ctx, tx, scanProject, "SELECT id, name, sort_order, default_group, default_base_branch, branch_prefix, verify_command FROM projects ORDER BY sort_order, id")
	if err != nil {
		return data, err
	}

	directories, err := readRows(ctx, tx, scanDirectory, directorySelect+" ORDER BY id")
	if err != nil {
		return data, err
	}
	directoriesByProject := make(map[int64][]Directory)
	for _, d := range directories {
		directoriesByProject[d.ProjectID] = append(directoriesByProject[d.ProjectID], d)
	}
	for i := range data.Projects {
		data.Projects[i].Directories = append([]Directory{}, directoriesByProject[data.Projects[i].ID]...)
	}

	rows, err := tx.QueryContext(ctx, "SELECT d.requirement_id, "+deliveryColumns+deliveryFrom+" ORDER BY d.group_name DESC, p.name COLLATE NOCASE, dir.id")
	if err != nil {
		return data, err
	}
	deliveries := make(map[int64][]Delivery)
	for rows.Next() {
		var id int64
		d, err := scanDeliveryForRequirement(rows, &id)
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
		data.Requirements[i].Projects = append([]Delivery{}, deliveries[data.Requirements[i].ID]...)
	}
	addBranchConflicts(&data)

	err = tx.QueryRowContext(ctx, `SELECT
		COALESCE((SELECT value FROM preferences WHERE key='last_version'), 0),
		COALESCE((SELECT value FROM preferences WHERE key='project_grouping'), 0) = 1`).
		Scan(&data.LastVersionID, &data.ProjectGrouping)
	if err != nil {
		return data, err
	}
	data.VersionSortMode, err = readVersionSortMode(ctx, tx)
	return data, err
}

func (s *Store) Directory(ctx context.Context, id int64) (Directory, error) {
	d, err := scanDirectory(s.db.QueryRowContext(ctx, directorySelect+" WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return Directory{}, errors.New("本地项目目录已不存在")
	}
	return d, err
}
