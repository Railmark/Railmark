'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import {
  Check, ChevronDown, ChevronsLeft, ChevronsRight, ChevronUp, LayoutGrid, List,
  Maximize2, Minus, Pencil, Plus, Save, SlidersHorizontal, Sparkles, Trash2, Undo2,
} from 'lucide-react'
import { useState } from 'react'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import canvasStyles from './workflow-canvas.module.scss'
import styles from './workflow-switcher.module.scss'

export function WorkflowHeaderBar({
  current,
  workflowCount,
  nodeCount,
  isAdmin,
  dirty,
  busy,
  savedFlag,
  isIsland,
  deckOpen,
  mobileView,
  onToggleDeck,
  onToggleMobileView,
  onRenameWorkflow,
  onSetDefault,
  onDelete,
  onCreate,
  onPersist,
}: {
  current: TeamWorkflow
  workflowCount: number
  nodeCount: number
  isAdmin: boolean
  dirty: boolean
  busy: boolean
  savedFlag: boolean
  isIsland: boolean
  deckOpen: boolean
  mobileView: 'list' | 'canvas'
  onToggleDeck: () => void
  onToggleMobileView: () => void
  onRenameWorkflow: (name: string) => Promise<void>
  onSetDefault: () => Promise<void>
  onDelete: () => void
  onCreate: () => void
  onPersist: () => void
}) {
  const hasHeader = useHasWorkspaceHeader()
  const [renameOpen, setRenameOpen] = useState(false)
  const [draftName, setDraftName] = useState(current.name)

  async function submitRename(): Promise<void> {
    const clean = draftName.trim()
    if (!clean || clean === current.name) { setRenameOpen(false); return }
    await onRenameWorkflow(clean)
    setRenameOpen(false)
  }

  const leftCluster = (
    <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate text-sm font-semibold text-foreground">{current.name}</span>
      {isAdmin && (
        <Popover open={renameOpen} onOpenChange={next => { setRenameOpen(next); if (next) setDraftName(current.name) }}>
          <PopoverTrigger>
            <Button type="button" size="icon-xs" variant="ghost" aria-label={t('重命名编排流')} className="shrink-0 rounded-full text-muted hover:text-foreground">
              <Pencil aria-hidden="true" className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="start" sideOffset={6} collisionPadding={8} className="w-72 p-3">
            <form className="space-y-2.5" onSubmit={e => { e.preventDefault(); void submitRename() }}>
              <PopoverTitle className="text-xs font-semibold">{t('重命名编排流')}</PopoverTitle>
              <Input aria-label={t('编排流名称')} value={draftName} onChange={e => setDraftName(e.target.value)} />
              <div className="flex justify-end gap-1.5">
                <Button type="button" size="xs" variant="outline" className="rounded-full" onClick={() => setRenameOpen(false)}>{t('取消')}</Button>
                <Button type="submit" size="xs" className="rounded-full" disabled={busy || !draftName.trim()}>{t('保存')}</Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      )}
      {current.isDefault ? (
        <Chip size="sm" variant="soft" color="accent" className="shrink-0"><Chip.Label>{t('默认')}</Chip.Label></Chip>
      ) : isAdmin && current.enabled && current.id > 0 ? (
        <Button type="button" size="xs" variant="ghost" disabled={busy} className="shrink-0 rounded-full px-2.5 text-muted hover:text-foreground" onClick={() => void onSetDefault()}>
          {t('设为默认')}
        </Button>
      ) : null}
      <span className="hidden shrink-0 text-xs tabular-nums text-muted sm:inline">{nodeCount} {t('节点')}</span>
      {dirty && (
        <Chip size="sm" variant="soft" color="warning" className="shrink-0"><Chip.Label>{t('未保存改动')}</Chip.Label></Chip>
      )}
    </div>
  )

  const rightActions = (
    <div className="flex shrink-0 items-center gap-1.5">
      {isIsland && (
        <Button type="button" size="xs" variant="ghost" className="hidden rounded-full text-muted hover:text-foreground md:inline-flex" onClick={onToggleDeck}>
          {deckOpen ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
          <span>{deckOpen ? t('收起流画廊 ({0})', workflowCount) : t('展开流画廊 ({0})', workflowCount)}</span>
        </Button>
      )}
      <Button
        type="button"
        size="icon-xs"
        variant="outline"
        aria-label={mobileView === 'list' ? t('切换到画布视图') : t('切换到阶段列表')}
        className="shrink-0 rounded-full md:hidden"
        onClick={onToggleMobileView}
      >
        {mobileView === 'list' ? <LayoutGrid aria-hidden="true" className="size-3.5" /> : <List aria-hidden="true" className="size-3.5" />}
      </Button>
      {isAdmin ? (
        <>
          <Button type="button" size="xs" variant="ghost" disabled={busy} aria-label={t('删除')} className="shrink-0 rounded-full px-2 text-muted hover:bg-danger/10 hover:text-danger" onClick={onDelete}>
            <Trash2 aria-hidden="true" className="size-3.5" /><span>{t('删除')}</span>
          </Button>
          <span className="mx-1 h-4 w-px shrink-0 bg-border/70" aria-hidden="true" />
          <Button type="button" size="xs" variant={dirty ? 'ghost' : 'secondary'} disabled={busy} className="shrink-0 rounded-full" onClick={onCreate}>
            <Plus aria-hidden="true" className="size-3.5" /><span>{t('新建编排流')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant={dirty || savedFlag ? 'default' : 'outline'}
            className="shrink-0 rounded-full px-3"
            isPending={busy}
            disabled={busy || !dirty}
            onClick={onPersist}
          >
            {!busy && (savedFlag ? <Check aria-hidden="true" className="size-3.5" /> : <Save aria-hidden="true" className="size-3.5" />)}
            <span>{savedFlag ? t('已保存') : t('保存编排')}</span>
          </Button>
        </>
      ) : (
        <Chip size="sm" variant="secondary"><Chip.Label>{t('只读预览（点节点可查看说明）')}</Chip.Label></Chip>
      )}
    </div>
  )

  return (
    <>
      <h1 id="team-workflow-title" data-detail-heading tabIndex={-1} className="sr-only">{t('编排流')}</h1>
      {hasHeader ? (
        <WorkspaceHeaderSlot tabs={leftCluster} actions={rightActions} />
      ) : (
        <header className={canvasStyles.inlineHeader}>
          {leftCluster}
          {rightActions}
        </header>
      )}
    </>
  )
}

export function WorkflowToolDock({
  isAdmin,
  open,
  zoomPercent,
  undoTitle,
  onToggleOpen,
  onAddNode,
  onAutoLayout,
  onZoomOut,
  onZoomIn,
  onFitView,
  onUndo,
}: {
  isAdmin: boolean
  open: boolean
  zoomPercent: number
  undoTitle?: string
  onToggleOpen: (open: boolean) => void
  onAddNode: (kind: 'bot' | 'review') => void
  onAutoLayout: () => void
  onZoomOut: () => void
  onZoomIn: () => void
  onFitView: () => void
  onUndo?: () => void
}) {
  return (
    <>
      {undoTitle && onUndo && (
        <div role="status" className="absolute bottom-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border/70 bg-surface px-3.5 py-1.5 text-xs shadow-[var(--surface-shadow)]">
          <span className="truncate text-muted">{t('已移除节点「')}<span className="font-medium text-foreground">{undoTitle}</span>」</span>
          <Button type="button" size="xs" variant="secondary" className="shrink-0 rounded-full" onClick={onUndo}>
            <Undo2 aria-hidden="true" className="size-3" />{t('撤销删除')}
          </Button>
        </div>
      )}

      {!open ? (
        <button
          type="button"
          className={cn(styles.cornerPill, styles.bottomLeftPill)}
          aria-label={t('展开画布工具坞')}
          onClick={() => onToggleOpen(true)}
        >
          <SlidersHorizontal className="size-3.5 text-muted" aria-hidden="true" />
          <span>{t('工具')} · <span className="tabular-nums">{zoomPercent}%</span></span>
          <ChevronsRight className="size-3.5 text-muted" aria-hidden="true" />
        </button>
      ) : (
        <div role="toolbar" aria-label={t('画布工具坞')} className={cn(styles.toolDock, canvasStyles.dockFocusGuard)}>
          <Button type="button" size="icon-xs" variant="ghost" className="rounded-full text-muted" aria-label={t('收起画布工具坞')} onClick={() => onToggleOpen(false)}>
            <ChevronsLeft className="size-3.5" aria-hidden="true" />
          </Button>
          {isAdmin && (
            <>
              <span className={styles.dockSep} aria-hidden="true" />
              <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={() => onAddNode('bot')}>
                <Plus aria-hidden="true" className="size-3.5" />{t('Bot 节点')}
              </Button>
              <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={() => onAddNode('review')}>
                <Plus aria-hidden="true" className="size-3.5" />{t('审阅节点')}
              </Button>
              <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={onAutoLayout}>
                <Sparkles aria-hidden="true" className="size-3" />{t('自动排布')}
              </Button>
            </>
          )}
          <span className={styles.dockSep} aria-hidden="true" />
          <div className={styles.zoomGroup}>
            <Button type="button" size="icon-xs" variant="ghost" className="size-5 rounded-full text-muted" aria-label={t('缩小画布')} onClick={onZoomOut}>
              <Minus className="size-3" aria-hidden="true" />
            </Button>
            <span className={styles.zoomPct}>{zoomPercent}%</span>
            <Button type="button" size="icon-xs" variant="ghost" className="size-5 rounded-full text-muted" aria-label={t('放大画布')} onClick={onZoomIn}>
              <Plus className="size-3" aria-hidden="true" />
            </Button>
            <Button type="button" size="icon-xs" variant="ghost" className="size-5 rounded-full text-muted" aria-label={t('适配画布')} title={t('适配画布')} onClick={onFitView}>
              <Maximize2 className="size-3" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
