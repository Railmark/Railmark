'use client'

import { Chip } from '@heroui/react/chip'
import { Bot, Check, LayoutGrid, List, Pencil, Plus, Save, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import type { TeamWorkflow } from '../../../lib/cloud/types'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'
import { Separator } from '../../ui/separator'
import { Spinner } from '../../ui/spinner'

export function WorkflowToolbar({
  current,
  workflows,
  nodeCount,
  isAdmin,
  dirty,
  busy,
  savedFlag,
  mobileView,
  onToggleMobileView,
  onSelectWorkflow,
  onCreateWorkflow,
  onRenameWorkflow,
  onAddNode,
  onPersist,
}: {
  current: TeamWorkflow
  workflows: TeamWorkflow[]
  nodeCount: number
  isAdmin: boolean
  dirty: boolean
  busy: boolean
  savedFlag: boolean
  mobileView: 'list' | 'canvas'
  onToggleMobileView: () => void
  onSelectWorkflow: (id: number) => void
  onCreateWorkflow: () => void
  onRenameWorkflow: (name: string) => Promise<void>
  onAddNode: (kind: 'bot' | 'review') => void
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
    <header className="flex flex-col gap-2 md:min-h-11 md:flex-row md:items-center md:justify-between md:gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 md:flex-nowrap md:gap-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h1
            id="team-workflow-title"
            data-detail-heading
            tabIndex={-1}
            className="shrink-0 text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none"
          >
            编排流
          </h1>
          <span className="shrink-0 text-xs tabular-nums text-muted md:hidden xl:inline">
            {workflows.length} 条流 · {nodeCount} 节点
          </span>
        </div>

        <OptionSelect
          aria-label="选择编排流"
          className="order-last w-full md:order-none md:w-72 lg:w-88"
          value={String(current.id)}
          options={workflows.map(w => ({ value: String(w.id), label: w.name }))}
          onChange={v => onSelectWorkflow(Number(v))}
        />

        <div className="ms-auto flex shrink-0 items-center gap-1 md:ms-0">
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
                    aria-label="重命名编排流"
                    title="重命名编排流"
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
                    <PopoverTitle className="text-xs font-semibold">重命名编排流</PopoverTitle>
                    <Input
                      aria-label="编排流名称"
                      value={draftName}
                      onChange={e => setDraftName(e.target.value)}
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button type="button" size="xs" variant="outline" onClick={() => setRenameOpen(false)}>取消</Button>
                      <Button type="submit" size="xs" disabled={busy || !draftName.trim()}>保存</Button>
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
                <Plus aria-hidden="true" />新建流
              </Button>
            </>
          )}
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={mobileView === 'list' ? '切换到画布视图' : '切换到阶段列表'}
            title={mobileView === 'list' ? '切换到画布视图' : '切换到阶段列表'}
            className="shrink-0 md:hidden"
            onClick={onToggleMobileView}
          >
            {mobileView === 'list' ? <LayoutGrid aria-hidden="true" className="size-3.5" /> : <List aria-hidden="true" className="size-3.5" />}
          </Button>
        </div>

        {dirty && (
          <Chip size="sm" variant="soft" color="warning" className="hidden shrink-0 sm:inline-flex">
            <Chip.Label>未保存改动</Chip.Label>
          </Chip>
        )}
      </div>

      {isAdmin ? (
        <div className="flex items-center justify-between gap-1.5 md:justify-end">
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="outline" className="px-2.5" onClick={() => onAddNode('bot')}>
              <Bot aria-hidden="true" className="hidden sm:inline" />+ Bot 节点
            </Button>
            <Button type="button" size="xs" variant="outline" className="px-2.5" onClick={() => onAddNode('review')}>
              <ShieldCheck aria-hidden="true" className="hidden sm:inline" />+ 审阅节点
            </Button>
          </div>
          <Separator orientation="vertical" isDecorative className="mx-0.5 hidden h-4 sm:block" />
          <Button
            type="button"
            size="xs"
            variant={dirty || savedFlag ? 'default' : 'outline'}
            className={!dirty && !savedFlag ? 'min-w-22 shrink-0 px-2.5 text-foreground/75 disabled:opacity-65 sm:min-w-24' : 'min-w-22 shrink-0 px-2.5 sm:min-w-24'}
            disabled={busy || !dirty}
            onClick={onPersist}
          >
            {busy ? <Spinner /> : savedFlag ? <Check aria-hidden="true" /> : <Save aria-hidden="true" />}
            {savedFlag ? '已保存' : '保存编排'}
          </Button>
        </div>
      ) : (
        <Chip size="sm" variant="secondary">
          <Chip.Label>只读预览（点节点可查看说明）</Chip.Label>
        </Chip>
      )}
    </header>
  )
}
