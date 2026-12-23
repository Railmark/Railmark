package railmark

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"railmark/lib/i18n"
)

type commentInput struct {
	ReplyTo  string  `json:"replyTo,omitempty"`
	Mentions []int64 `json:"mentions,omitempty"`
	ID       string  `json:"id"`
	Body     string  `json:"body"`
}

type localComment struct {
	RootID string `json:"rootId"`
	commentInput
	RequirementID int64  `json:"requirementId"`
	AuthorID      int64  `json:"authorId"`
	AuthorName    string `json:"authorName"`
	CreatedAt     string `json:"createdAt"`
}

// Discussion deliberately never touches requirements, logs or planning_revision.
func (s *Store) Discussion(ctx context.Context, id int64, message string) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var frozen bool
	if err = tx.QueryRowContext(ctx, `SELECT r.state='canceled' OR coalesce(v.state='released',false)
 OR coalesce(p.state='canceled',false) FROM requirements r LEFT JOIN versions v ON v.id=r.version_id
 LEFT JOIN requirements p ON p.id=r.parent_id WHERE r.id=?`, id).Scan(&frozen); err != nil {
		return "", err
	}
	if message != "" {
		var input commentInput
		if err = json.Unmarshal([]byte(message), &input); err != nil {
			return "", err
		}
		input.Body = strings.TrimSpace(input.Body)
		if input.Body == "" || utf8.RuneCountInString(input.Body) > 8000 || len(input.ID) != 36 {
			return "", i18n.New("评论内容或编号无效")
		}
		if err = appendComment(ctx, tx, id, input, frozen); err != nil {
			return "", err
		}
	}
	var result string
	err = tx.QueryRowContext(ctx, `SELECT json_group_array(json(body)) FROM
 (SELECT body FROM requirement_comments WHERE requirement_id=? ORDER BY seq)`, id).Scan(&result)
	if err != nil {
		return "", err
	}
	return result, tx.Commit()
}

func appendComment(ctx context.Context, tx *sql.Tx, id int64, input commentInput, frozen bool) error {
	var raw string
	err := tx.QueryRowContext(ctx, "select body from requirement_comments where requirement_id=? and id=?", id, input.ID).Scan(&raw)
	if err == nil {
		var saved localComment
		if json.Unmarshal([]byte(raw), &saved) != nil || saved.Body != input.Body || saved.ReplyTo != input.ReplyTo || !slices.Equal(saved.Mentions, input.Mentions) {
			return i18n.New("该评论编号已使用")
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if frozen {
		return i18n.New("讨论已冻结")
	}
	root := input.ID
	if input.ReplyTo != "" {
		if err = tx.QueryRowContext(ctx, "select coalesce(body->>'rootId',id) from requirement_comments where requirement_id=? and id=?", id, input.ReplyTo).Scan(&root); err != nil {
			return i18n.New("原评论不属于此需求")
		}
	}
	for _, member := range input.Mentions {
		var valid bool
		if err = tx.QueryRowContext(ctx, "select exists(select 1 from local_actors where id=? and body->>'enabled'=1 and body->>'kind'='human')", member).Scan(&valid); err != nil {
			return err
		}
		if !valid {
			return i18n.New("成员已失效，请重新选择")
		}
	}
	row := localComment{RootID: root, commentInput: input, RequirementID: id, AuthorName: "本地记录", CreatedAt: time.Now().UTC().Format(time.RFC3339Nano)}
	data, err := json.Marshal(row)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "insert into requirement_comments(requirement_id,id,body) values(?,?,?)", id, input.ID, string(data))
	return err
}
