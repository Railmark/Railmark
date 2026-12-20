'use client'

import { t } from '../../../lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Bot, Check, LayoutGrid, List, Pencil, Plus, Save, ShieldCheck, Undo2 } from 'lucide-react'
import { useState } from 'react'
import type { TeamWorkflow } from '../../../lib/cloud/types'
import { DiscardChangesDialog } from '../../editors/discard-changes-dialog'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'
import { Separator } from '../../ui/separator'

export function WorkflowToolbar({
  current,
  workflows,
  nodeCount,
  isAdmin,
  dirty,
  busy,
  savedFlag,
  undoTitle,
  mobileView,
  onToggleMobileView,
  onSelectWorkflow,
  onCreateWorkflow,
  onRenameWorkflow,
  onAddNode,
  onUndo,
  onPersist,
}: {
  current: TeamWorkflow
  workflows: TeamWorkflow[]
  nodeCount: number
  isAdmin: boolean
  dirty: boolean
  busy: boolean
  savedFlag: boolean
  undoTitle?: string
  mobileView: 'list' | 'canvas'
  onToggleMobileView: () => void
  onSelectWorkflow: (id: number) => void
  onCreateWorkflow: () => void
  onRenameWorkflow: (name: string) => Promise<void>
  onAddNode: (kind: 'bot' | 'review') => void
  onUndo?: () => void
  onPersist: () => void
}) {
  const [renameOpen, setRenameOpen] = useState(false)
  const [draftName, setDraftName] = useState(current.name)
  const [pendingWfId, setPendingWfId] = useState<number>()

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
    <>
      <header className="@container flex flex-col gap-2">
        <div className="flex flex-col gap-2 @min-[52rem]:min-h-11 @min-[52rem]:flex-row @min-[52rem]:items-center @min-[52rem]:justify-between @min-[52rem]:gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 @min-[52rem]:flex-nowrap @min-[52rem]:gap-2">
            <div className="flex min-w-0 items-baseline gap-2">
              <h1
                id="team-workflow-title"
                data-detail-heading
                tabIndex={-1}
                className="shrink-0 text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none"
              >
                {t('编排流')}
              </h1>
              <span className="shrink-0 text-xs tabular-nums text-muted @min-[52rem]:hidden @min-[70rem]:inline">
                {workflows.length} {t('条流 ·')} {nodeCount} {t('节点')}
              </span>
            </div>

            <OptionSelect
              aria-label={t('选择编排流')}
              className="order-last w-full @min-[52rem]:order-none @min-[52rem]:w-64 @min-[68rem]:w-84"
              value={String(current.id)}
              options={workflows.map(w => ({ value: String(w.id), label: w.name }))}
              onChange={v => {
                const nextId = Number(v)
                if (nextId === current.id) return
                if (dirty) setPendingWfId(nextId)
                else onSelectWorkflow(nextId)
              }}
            />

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
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    className="shrink-0 px-2.5 text-muted hover:text-foreground"
                    onClick={onCreateWorkflow}
                  >
                    <Plus aria-hidden="true" />{t('新建流')}
                  </Button>
                </>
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
                  <Bot aria-hidden="true" className="hidden sm:inline" />{t('+ Bot 节点')}
                </Button>
                <Button type="button" size="xs" variant="outline" onClick={() => onAddNode('review')}>
                  <ShieldCheck aria-hidden="true" className="hidden sm:inline" />{t('+ 审阅节点')}
                </Button>
              </div>
              <Separator orientation="vertical" isDecorative className="mx-0.5 hidden h-4 @min-[52rem]:block" />
              <Button
                type="button"
                size="sm"
                variant={dirty || savedFlag ? 'default' : 'outline'}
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

      {pendingWfId !== undefined && (
        <DiscardChangesDialog
          description={t('切换编排流后，当前画布上未保存的节点与连线修改会丢失。')}
          onKeep={() => setPendingWfId(undefined)}
          onDiscard={() => {
            const target = pendingWfId
            setPendingWfId(undefined)
            onSelectWorkflow(target)
          }}
        />
      )}
    </>
  )
}
