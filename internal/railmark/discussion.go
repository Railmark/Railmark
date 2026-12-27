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

	"github.com/google/uuid"
	"railmark/lib/i18n"
)

type quotePart struct {
	BlockID string `json:"blockId"`
	Section string `json:"section,omitempty"`
	Start   int    `json:"start"`
	Text    string `json:"text"`
	Before  string `json:"before"`
	After   string `json:"after"`
}

type discussionResolution struct {
	Resolved bool   `json:"resolved"`
	At       string `json:"at"`
	By       string `json:"by"`
}

type commentInput struct {
	Anchor      []quotePart `json:"anchor,omitempty"`
	BotMentions []int64     `json:"botMentions,omitempty"`
	ReplyTo     string      `json:"replyTo,omitempty"`
	Mentions    []int64     `json:"mentions,omitempty"`
	ID          string      `json:"id"`
	Body        string      `json:"body"`
}

type localComment struct {
	AuthorKind  string                 `json:"authorKind,omitempty"`
	ResolvedAt  string                 `json:"resolvedAt,omitempty"`
	Resolutions []discussionResolution `json:"resolutions,omitempty"`
	RootID      string                 `json:"rootId"`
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
	var exists int64
	if err = tx.QueryRowContext(ctx, "select id from requirements where id=?", id).Scan(&exists); err != nil {
		return "", err
	}
	if message != "" {
		var cmd struct {
			commentInput
			Resolved *bool `json:"resolved"`
		}
		if err = json.Unmarshal([]byte(message), &cmd); err != nil {
			return "", err
		}
		if cmd.Resolved != nil {
			err = resolveLocal(ctx, tx, id, cmd.ID, *cmd.Resolved)
		} else {
			err = appendComment(ctx, tx, id, cmd.commentInput)
		}
		if err != nil {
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

func appendComment(ctx context.Context, tx *sql.Tx, id int64, input commentInput) error {
	input.Body = strings.TrimSpace(input.Body)
	if input.Body == "" || utf8.RuneCountInString(input.Body) > 8000 || len(input.ID) != 36 {
		return i18n.New("评论内容或编号无效")
	}
	size := 0
	for _, p := range input.Anchor {
		size += utf8.RuneCountInString(p.Text)
		if len(input.Anchor) > 128 || input.ReplyTo != "" || size > 16000 || strings.TrimSpace(p.Text) == "" ||
			p.Start < 0 || len(p.BlockID) > 128 || len(p.Section) > 256 || utf8.RuneCountInString(p.Before) > 96 || utf8.RuneCountInString(p.After) > 96 {
			return i18n.New("请选择较短的原文后再评论")
		}
	}
	var raw string
	err := tx.QueryRowContext(ctx, "select body from requirement_comments where requirement_id=? and id=?", id, input.ID).Scan(&raw)
	if err == nil {
		var saved localComment
		if json.Unmarshal([]byte(raw), &saved) != nil || saved.AuthorID != 0 || !slices.Equal(saved.Anchor, input.Anchor) || !slices.Equal(saved.BotMentions, input.BotMentions) || saved.Body != input.Body || saved.ReplyTo != input.ReplyTo || !slices.Equal(saved.Mentions, input.Mentions) {
			return i18n.New("该评论编号已使用")
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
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
	for _, bot := range input.BotMentions {
		if _, err := localReplyBot(ctx, tx, bot); err != nil {
			return err
		}
	}
	row := localComment{AuthorKind: "human", RootID: root, commentInput: input, RequirementID: id, AuthorName: "本地记录", CreatedAt: time.Now().UTC().Format(time.RFC3339Nano)}
	data, err := json.Marshal(row)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "insert into requirement_comments(requirement_id,id,body) values(?,?,?)", id, input.ID, string(data))
	return err
}

func resolveLocal(ctx context.Context, tx *sql.Tx, id int64, key string, resolved bool) error {
	var raw string
	if err := tx.QueryRowContext(ctx, "select body from requirement_comments where requirement_id=? and id=?", id, key).Scan(&raw); err != nil {
		return err
	}
	var row localComment
	if json.Unmarshal([]byte(raw), &row) != nil || row.AuthorID != 0 || row.ReplyTo != "" {
		return i18n.New("无法更改此讨论的状态")
	}
	if (row.ResolvedAt != "") == resolved {
		return nil
	}
	at := time.Now().UTC().Format(time.RFC3339Nano)
	row.ResolvedAt = ""
	if resolved {
		row.ResolvedAt = at
	}
	row.Resolutions = append(row.Resolutions, discussionResolution{Resolved: resolved, At: at, By: "本地记录"})
	data, err := json.Marshal(row)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "update requirement_comments set body=? where requirement_id=? and id=?", string(data), id, key)
	return err
}

func localReplyBot(ctx context.Context, tx *sql.Tx, id int64) (string, error) {
	var name string
	err := tx.QueryRowContext(ctx, "select body->>'displayName' from local_actors where id=? and body->>'enabled'=1 and body->>'kind'='bot'", id).Scan(&name)
	if err != nil || strings.TrimSpace(name) == "" {
		return "", i18n.New("成员已失效，请重新选择")
	}
	return name, nil
}

// InsertConsultReply is only for a completed local, read-only consultation.
// The discussion bridge for ordinary users never accepts bot authorship.
func (s *Store) InsertConsultReply(ctx context.Context, requirementID int64, commentID string, botID int64, body string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var raw string
	if err = tx.QueryRowContext(ctx, "select body from requirement_comments where requirement_id=? and id=?", requirementID, commentID).Scan(&raw); err != nil {
		return err
	}
	var parent localComment
	body = strings.TrimSpace(body)
	if json.Unmarshal([]byte(raw), &parent) != nil || !slices.Contains(parent.BotMentions, botID) || parent.AuthorID != 0 || body == "" || utf8.RuneCountInString(body) > 8000 {
		return i18n.New("评论内容或编号无效")
	}
	var exists bool
	err = tx.QueryRowContext(ctx, `select exists(select 1 from requirement_comments where requirement_id=? and body->>'replyTo'=? and body->>'authorId'=? and body->>'authorKind'='bot')`, requirementID, commentID, botID).Scan(&exists)
	if err != nil || exists {
		return err
	}
	name, err := localReplyBot(ctx, tx, botID)
	if err != nil {
		return err
	}
	row := localComment{RootID: parent.RootID, RequirementID: requirementID, AuthorID: botID, AuthorName: name, AuthorKind: "bot",
		CreatedAt: time.Now().UTC().Format(time.RFC3339Nano), commentInput: commentInput{ID: uuid.NewString(), ReplyTo: commentID, Body: body}}
	data, err := json.Marshal(row)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "insert into requirement_comments(requirement_id,id,body) values(?,?,?)", requirementID, row.ID, string(data))
	if err != nil {
		return err
	}
	return tx.Commit()
}
