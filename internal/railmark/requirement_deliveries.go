package railmark

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

const deliveryColumns = "dir.id, p.id, p.name, dir.path, d.group_name, d.state, d.branch, d.base_branch, d.push_target"
const deliveryFrom = " FROM deliveries d JOIN directories dir ON dir.id=d.directory_id JOIN projects p ON p.id=dir.project_id"

func deliveryFields(d *Delivery) []any {
	return []any{&d.DirectoryID, &d.ProjectID, &d.ProjectName, &d.Path, &d.Group, &d.State, &d.Branch, &d.BaseBranch, &d.PushTarget}
}

func scanDelivery(row scanner) (Delivery, error) {
	d := Delivery{Conflicts: []string{}}
	err := row.Scan(deliveryFields(&d)...)
	return d, err
}

func scanDeliveryForRequirement(row scanner, id *int64) (Delivery, error) {
	d := Delivery{Conflicts: []string{}}
	err := row.Scan(append([]any{id}, deliveryFields(&d)...)...)
	return d, err
}

type deliveryKey struct {
	directoryID int64
	group       string
}

func saveDeliveries(ctx context.Context, tx *sql.Tx, id int64, links []ProjectLink, probes []scannedDirectory, previous []Delivery) ([]Delivery, error) {
	known := make(map[int64]bool)
	for _, d := range previous {
		known[d.DirectoryID] = true
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM deliveries WHERE requirement_id=?", id); err != nil {
		return nil, err
	}

	deliveries := make([]Delivery, 0, len(links))
	seen := make(map[deliveryKey]bool)
	for i, link := range links {
		dir, err := resolveDirectory(ctx, tx, link, probes[i], known)
		if err != nil {
			return nil, err
		}
		key := deliveryKey{dir.ID, link.Group}
		if seen[key] {
			return nil, errors.New("同一组中重复关联了同一个项目目录")
		}
		seen[key] = true
		_, err = tx.ExecContext(ctx, `INSERT INTO deliveries
            (requirement_id,directory_id,group_name,state,branch,base_branch,push_target) VALUES (?,?,?,?,?,?,?)`,
			id, dir.ID, link.Group, link.State, link.Branch, link.BaseBranch, link.PushTarget)
		if err != nil {
			return nil, err
		}
		d, err := scanDelivery(tx.QueryRowContext(ctx, "SELECT "+deliveryColumns+deliveryFrom+
			" WHERE d.requirement_id=? AND d.directory_id=? AND d.group_name=?", id, dir.ID, link.Group))
		if err != nil {
			return nil, err
		}
		deliveries = append(deliveries, d)
	}
	return deliveries, nil
}

func resolveDirectory(ctx context.Context, tx *sql.Tx, link ProjectLink, probe scannedDirectory, known map[int64]bool) (Directory, error) {
	if link.DirectoryID == 0 {
		return saveDirectory(ctx, tx, probe, link.ProjectID, link.ProjectName)
	}
	dir, err := scanDirectory(tx.QueryRowContext(ctx, directorySelect+" WHERE id=?", link.DirectoryID))
	if errors.Is(err, sql.ErrNoRows) {
		return Directory{}, errors.New("所选项目目录已不存在")
	}
	if err != nil {
		return Directory{}, err
	}
	if !known[dir.ID] {
		if _, err := canonicalDirectory(dir.Path); err != nil {
			return Directory{}, fmt.Errorf("%s：%w", dir.Path, err)
		}
	}
	return dir, err
}
