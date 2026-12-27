package main

import (
	"context"
	"maps"
	"strings"

	"railmark/lib/i18n"
)

// dispatchRPC binds owner proof to the signed-in desktop session. Never
// mutate the caller's map or return credentials to the rendering process.
func (a *Automation) dispatchRPC(ctx context.Context, scope string, team int64, mode, op string, p map[string]any, out any) error {
	who, err := parseCloudGitScope(scope)
	if err != nil || who.teamID != team || a.desk == nil {
		return changed
	}
	sess, ok := a.cloudAuthState().snapshot(scope, team)
	if !ok || !strings.EqualFold(who.origin, sess.endpoint) {
		return changed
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
	client := newCloudAuthClient()
	defer client.CloseIdleConnections()
	_, err = cloudPostJSON(ctx, client, sess, "/rest/v1/rpc/dispatch", map[string]any{
		"t": team, "account": who.userID, "op": op, "p": body,
	}, out)
	return err
}
