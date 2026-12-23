'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ArrowLeft, Check, LayoutGrid, List, Pencil, Plus, Save, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'

export function WorkflowToolbar({
  onBack,
  current,
  nodeCount,
  isAdmin,
  dirty,
  busy,
  savedFlag,
  undoTitle,
  mobileView,
  onToggleMobileView,
  onRenameWorkflow,
  onSetDefault,
  onDelete,
  onAddNode,
  onUndo,
  onPersist,
}: {
  current: TeamWorkflow
  nodeCount: number
  isAdmin: boolean
  dirty: boolean
  busy: boolean
  savedFlag: boolean
  undoTitle?: string
  onBack: () => void
  mobileView: 'list' | 'canvas'
  onToggleMobileView: () => void
  onRenameWorkflow: (name: string) => Promise<void>
  onSetDefault: () => Promise<void>
  onDelete: () => void
  onAddNode: (kind: 'bot' | 'review') => void
  onUndo?: () => void
  onPersist: () => void
}) {
  const [renameOpen, setRenameOpen] = useState(false)
  const [draftName, setDraftName] = useState(current.name)

  async function submitRename(): Promise<void> {
    const clean = draftName.trim()
    if (!clean || clean === current.name) {
      setRenameOpen(false)
      return
    }
    await onRenameWorkflow(clean)
    setRenameOpen(false)
  }

  return (
    <header className="@container flex flex-col gap-2">
      <div className="flex flex-col gap-2 @min-[52rem]:min-h-11 @min-[52rem]:flex-row @min-[52rem]:items-center @min-[52rem]:justify-between @min-[52rem]:gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 @min-[52rem]:flex-nowrap @min-[52rem]:gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="shrink-0 px-2 text-muted hover:text-foreground"
            onClick={onBack}
          >
            <ArrowLeft aria-hidden="true" />{t('返回列表')}
          </Button>
          <div className="flex min-w-0 items-baseline gap-2">
            <h1 id="team-workflow-title" data-detail-heading tabIndex={-1} className="sr-only">
              {t('编排流')}
            </h1>
            <span className="min-w-0 truncate text-sm font-semibold">{current.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted">
              {nodeCount} {t('节点')}
            </span>
          </div>

          <div className="ms-auto flex shrink-0 items-center gap-1 @min-[52rem]:ms-0">
            {isAdmin && (
              <>
                <Popover
                  open={renameOpen}
                  onOpenChange={next => {
                    setRenameOpen(next)
                    if (next) setDraftName(current.name)
                  }}
                >
                  <PopoverTrigger>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t('重命名编排流')}
                      className="shrink-0 text-muted hover:text-foreground"
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="bottom" align="end" sideOffset={6} collisionPadding={8} className="w-72 p-3">
                    <form
                      className="space-y-2.5"
                      onSubmit={e => {
                        e.preventDefault()
                        void submitRename()
                      }}
                    >
                      <PopoverTitle className="text-xs font-semibold">{t('重命名编排流')}</PopoverTitle>
                      <Input
                        aria-label={t('编排流名称')}
                        value={draftName}
                        onChange={e => setDraftName(e.target.value)}
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button type="button" size="xs" variant="outline" onClick={() => setRenameOpen(false)}>{t('取消')}</Button>
                        <Button type="submit" size="xs" disabled={busy || !draftName.trim()}>{t('保存')}</Button>
                      </div>
                    </form>
                  </PopoverContent>
                </Popover>
                {current.isDefault ? (
                  <Chip size="sm" variant="soft" color="accent" className="shrink-0"><Chip.Label>{t('默认')}</Chip.Label></Chip>
                ) : current.enabled && current.id > 0 ? (
                  <Button type="button" size="sm" variant="ghost" disabled={busy}
                    className="shrink-0 px-2.5 text-muted hover:text-foreground" onClick={() => void onSetDefault()}>
                    {t('设为默认')}
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="ghost" disabled={busy}
                  className="shrink-0 px-2 text-muted hover:text-danger" onClick={onDelete}>
                  <Trash2 aria-hidden="true" className="size-3.5" />{t('删除')}
                </Button>
              </>
            )}
            {!isAdmin && current.isDefault && (
              <Chip size="sm" variant="soft" color="accent" className="shrink-0"><Chip.Label>{t('默认')}</Chip.Label></Chip>
            )}
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label={mobileView === 'list' ? t('切换到画布视图') : t('切换到阶段列表')}
              title={mobileView === 'list' ? t('切换到画布视图') : t('切换到阶段列表')}
              className="shrink-0 md:hidden"
              onClick={onToggleMobileView}
            >
              {mobileView === 'list' ? <LayoutGrid aria-hidden="true" className="size-3.5" /> : <List aria-hidden="true" className="size-3.5" />}
            </Button>
          </div>

          {dirty && (
            <Chip size="sm" variant="soft" color="warning" className="inline-flex shrink-0">
              <Chip.Label>
                <span className="sm:hidden">{t('未保存')}</span>
                <span className="hidden sm:inline">{t('未保存改动')}</span>
              </Chip.Label>
            </Chip>
          )}
        </div>

        {isAdmin ? (
          <div className="flex items-center justify-between gap-1.5 @min-[52rem]:justify-end">
            <div className="flex items-center gap-1.5">
              <Button type="button" size="xs" variant="outline" onClick={() => onAddNode('bot')}>
                <Plus aria-hidden="true" />{t('Bot 节点')}
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => onAddNode('review')}>
                <Plus aria-hidden="true" />{t('审阅节点')}
              </Button>
            </div>
            <Separator orientation="vertical" isDecorative className="mx-0.5 hidden h-4 @min-[52rem]:block" />
            <Button
              type="button"
              size="sm"
              variant={dirty || savedFlag ? 'default' : 'ghost'}
              className="min-w-22 shrink-0 px-2.5 sm:min-w-24"
              isPending={busy}
              disabled={busy || !dirty}
              onClick={onPersist}
            >
              {!busy && (savedFlag ? <Check aria-hidden="true" /> : <Save aria-hidden="true" />)}
              {savedFlag ? t('已保存') : t('保存编排')}
            </Button>
          </div>
        ) : (
          <Chip size="sm" variant="secondary">
            <Chip.Label>{t('只读预览（点节点可查看说明）')}</Chip.Label>
          </Chip>
        )}
      </div>

      {undoTitle && onUndo && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-[var(--surface-lane)] px-3 py-1.5 text-xs">
          <span className="truncate text-muted">{t('已移除节点「')}<span className="font-medium text-foreground">{undoTitle}</span>」</span>
          <Button type="button" size="xs" variant="secondary" className="shrink-0" onClick={onUndo}>
            <Undo2 aria-hidden="true" className="size-3" />{t('撤销删除')}
          </Button>
        </div>
      )}
    </header>
  )
}
