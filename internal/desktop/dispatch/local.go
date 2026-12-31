package dispatch

import (
	"context"
	"encoding/json"
	"sync"

	"railmark/internal/desktop"
	"railmark/lib/i18n"
)

type localConsult struct {
	SpaceKey, CommentID          string
	TeamID, RequirementID, BotID int64
}

var activeConsults sync.Map

func (a *Service) ConsultLocal(ctx context.Context, raw string) (string, error) {
	var req localConsult
	if a.desk == nil || len(raw) > 4096 || json.Unmarshal([]byte(raw), &req) != nil || req.BotID <= 0 || req.RequirementID <= 0 || len(req.CommentID) != 36 {
		return "", i18n.Display(desktop.ErrChanged)
	}
	ctx, stop, sess, err := a.desk.Spaces.EnterLocal(ctx, req.SpaceKey, true)
	if err != nil {
		return "", i18n.Display(err)
	}
	defer stop()
	if req.TeamID != sess.Team {
		return "", i18n.Display(desktop.ErrChanged)
	}
	if _, busy := activeConsults.LoadOrStore(req, true); busy {
		return "", i18n.Display(i18n.New("Bot 正在回复这条评论"))
	}
	defer activeConsults.Delete(req)
	s, err := sess.Store.ConsultSource(ctx, req.RequirementID, req.CommentID, req.BotID)
	if err != nil {
		return "", i18n.Display(err)
	}
	resp := Reply{Body: s.Answer, Engine: s.Engine, Model: s.Model}
	if s.Answer == "" {
		task := Task{BotID: req.BotID, Mode: "personal", Engine: s.Engine, Model: s.Model, Thinking: s.Thinking,
			Role: s.Role, Prompt: s.Prompt, Title: s.Title, Quote: s.Quote, Context: s.Context, Question: s.Question, History: s.History}
		env := a.consultEnvironment(consultDevice{})
		if err := task.check(env); err != nil {
			resp.Error = i18n.Display(err).Error()
		} else {
			resp = task.reply(ctx, env)
			if resp.Body != "" {
				if err := sess.Store.InsertConsultReply(ctx, req.RequirementID, req.CommentID, req.BotID, resp.Body); err != nil {
					return "", i18n.Display(err)
				}
			}
		}
	}
	data, err := json.Marshal(resp)
	return string(data), err
}
