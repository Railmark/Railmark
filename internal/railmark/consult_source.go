package railmark

import (
	"context"
	"encoding/json"
	"strings"

	"railmark/lib/i18n"
)

// ConsultSource is rebuilt from the selected local store. Never accept an
// engine, task prompt or arbitrary file path through the rendering bridge.
type ConsultSource struct {
	Engine, Model, Thinking, Prompt, Role   string
	Question, Title, Context, Quote, Answer string
	History                                 []string
}

func (s *Store) ConsultSource(ctx context.Context, requirementID int64, commentID string, botID int64) (ConsultSource, error) {
	var q ConsultSource
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return q, err
	}
	defer tx.Rollback()
	var root, quote string
	err = tx.QueryRowContext(ctx, `select
		coalesce(nullif(b.body->>'botEngine',''),'codex'),
		coalesce(b.body->>'$.botConfig.modelOverride',''),coalesce(b.body->>'$.botConfig.reasoningEffort',''),
		coalesce(b.body->>'botPrompt',''),coalesce(b.body->>'$.botConfig.roleLabel',b.body->>'displayName',''),
		r.title,r.background||char(10)||r.implementation||char(10)||r.scope||char(10)||r.acceptance,
		c.body->>'body',a.id,coalesce(a.body->'anchor','[]')
		from requirements r join requirement_comments c on c.requirement_id=r.id
		join requirement_comments a on a.requirement_id=r.id and a.id=coalesce(c.body->>'rootId',c.id)
		join local_actors b on b.id=?3
		where r.id=?1 and c.id=?2 and b.body->>'enabled'=1 and b.body->>'kind'='bot'
		and coalesce(c.body->>'authorKind','human')='human'
		and exists(select 1 from json_each(c.body,'$.botMentions') where value=b.id)`,
		requirementID, commentID, botID).Scan(&q.Engine, &q.Model, &q.Thinking, &q.Prompt, &q.Role, &q.Title, &q.Context, &q.Question, &root, &quote)
	if err != nil {
		return q, i18n.New("原评论未提及此 Bot 或 Bot 已停用")
	}
	var parts []struct{ Text string }
	if err = json.Unmarshal([]byte(quote), &parts); err != nil {
		return q, err
	}
	text := []string{}
	for _, part := range parts {
		text = append(text, part.Text)
	}
	q.Quote = strings.Join(text, "\n")
	rows, err := tx.QueryContext(ctx, `select body->>'body', body->>'authorName',
		coalesce(body->>'authorKind'='bot' and body->>'authorId'=?4 and body->>'replyTo'=?2,0)
		from requirement_comments where requirement_id=?1 and id<>?2
		and coalesce(body->>'rootId',id)=?3 order by seq`, requirementID, commentID, root, botID)
	if err != nil {
		return q, err
	}
	defer rows.Close()
	for rows.Next() {
		var body, author string
		var answered bool
		if err := rows.Scan(&body, &author, &answered); err != nil {
			return q, err
		}
		if answered {
			q.Answer = body
		}
		q.History = append(q.History, author+"："+body)
	}
	return q, rows.Err()
}
