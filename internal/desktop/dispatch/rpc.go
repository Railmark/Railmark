package dispatch

import (
	"context"
	"maps"
	"strings"

	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/lib/i18n"
)

// RPC binds owner proof to the signed-in desktop session. Never
// mutate the caller's map or return credentials to the rendering process.
func (a *Service) RPC(ctx context.Context, scope string, team int64, mode, op string, p map[string]any, out any) error {
	who, err := cloud.ParseGitScope(scope)
	if err != nil || who.TeamID != team || a.desk == nil {
		return desktop.ErrChanged
	}
	sess, ok := a.desk.Spaces.Cloud.Snapshot(scope, team)
	if !ok || !strings.EqualFold(who.Origin, sess.Endpoint) {
		return desktop.ErrChanged
	}
	body := make(map[string]any, len(p)+2)
	maps.Copy(body, p)
	if mode != "" {
		device, err := a.pairedDevice(scope, team, mode)
		if err != nil {
			return err
		}
		if id, ok := body["id"]; ok && id != device.ID {
			return i18n.New("电脑授权已更换，请重新发起请求")
		}
		body["id"], body["secret"] = device.ID, device.Secret
	}
	client := cloud.NewClient()
	defer client.CloseIdleConnections()
	_, err = cloud.PostJSON(ctx, client, sess, "/rest/v1/rpc/dispatch", map[string]any{
		"t": team, "account": who.UserID, "op": op, "p": body,
	}, out)
	return err
}
