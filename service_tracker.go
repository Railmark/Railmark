package main

import (
	"context"

	"railmark/internal/railmark"
)

// Tracker 放交付核对与删除类接口，单独生成 lib/mygo-tracker.ts，避免 lib/mygo.ts 超过单文件行数上限。
type Tracker struct {
	desk *Desk
}

func (t *Tracker) DeliveryGit(ctx context.Context, versionID int64) ([]railmark.DeliveryGit, error) {
	return t.desk.store.DeliveryGit(ctx, versionID)
}

func (t *Tracker) DeleteRequirement(ctx context.Context, id int64, logCount, deliveryCount int) error {
	return t.desk.store.DeleteRequirement(ctx, id, logCount, deliveryCount)
}

func (t *Tracker) RemoveDirectory(ctx context.Context, id int64) error {
	return t.desk.store.RemoveDirectory(ctx, id)
}

func (t *Tracker) RemoveProject(ctx context.Context, id int64) error {
	return t.desk.store.RemoveProject(ctx, id)
}

// ReorderProjects 保存本地项目列表的自定义顺序，ids 需包含全部项目。
func (t *Tracker) ReorderProjects(ctx context.Context, ids []int64) error {
	_, err := t.desk.store.ReorderProjects(ctx, ids)
	return err
}
