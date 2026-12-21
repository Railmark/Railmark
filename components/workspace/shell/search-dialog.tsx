'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Autocomplete } from '@heroui/react/autocomplete'
import { Header } from '@heroui/react/header'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { FolderGit2, Kanban, LayoutDashboard, Plus } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { deriveBusinessLines, normalizeDirectionName, useBusinessLines } from '@/lib/business-lines'
import type { Requirement, Workspace } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { matchesQuery, requirementMatches } from '@/lib/workspace-data'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { PickerSearchField } from '@/components/ui/picker-search-field'
import { DirectionBadge, DirectionDot } from '../shared/direction-badge'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { StateGlyph } from '../shared/status'

type PaletteEntry = { key: string, run: () => void }

export function SearchDialog({
  data, onClose, onRequirement, onDirection, onProject, onCreateRequirement, onToggleBoard, onDashboard, onProjects,
}: {
  data: Workspace
  onClose: () => void
  onRequirement: (requirement: Requirement) => void
  onDirection?: (direction: string) => void
  onProject: (id: number) => void
  onCreateRequirement?: () => void
  onToggleBoard?: () => void
  onDashboard?: () => void
  onProjects?: () => void
}) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const catalog = useBusinessLines(state => state.catalog)
  const matched = data.requirements.filter(req => requirementMatches(req, query))
  // 列表按创建顺序固定排列；无关键词时这里单独按更新时间取最近更新的需求。
  const requirements = (query.trim() ? matched : [...matched].sort((a, b) =>
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id - a.id)).slice(0, 12)
  const businessLines = onDirection
    ? deriveBusinessLines(data.requirements, catalog).lines
      .filter(line => !query.trim() || matchesQuery(query, line.name, line.description))
      .slice(0, 6)
    : []
  const projects = query.trim() ? data.projects.filter(p => matchesQuery(query, p.name, ...p.directories.map(d => d.path))).slice(0, 8) : []
  const versionNames = new Map(data.versions.map(version => [version.id, version.name]))

  const actions = [
    onCreateRequirement && { id: 'cmd-new-req', label: t('新建需求'), shortcut: 'C', Icon: Plus, run: onCreateRequirement },
    onToggleBoard && { id: 'cmd-toggle-board', label: t('切换列表 / 看板视图'), shortcut: 'B', Icon: Kanban, run: onToggleBoard },
    onDashboard && { id: 'cmd-dashboard', label: t('前往版本总览'), Icon: LayoutDashboard, run: onDashboard },
    onProjects && { id: 'cmd-projects', label: t('前往本地项目库'), Icon: FolderGit2, run: onProjects },
  ].filter((item): item is { id: string, label: string, shortcut?: string, Icon: typeof Plus, run: () => void } => Boolean(item))
    .filter(item => matchesQuery(query, item.label, item.shortcut ?? ''))

  const entries: PaletteEntry[] = [
    ...actions.map(action => ({ key: action.id, run: action.run })),
    ...businessLines.map(line => ({ key: `dir-${line.name}`, run: () => onDirection?.(line.name) })),
    ...requirements.map(req => ({ key: `req-${req.id}`, run: () => onRequirement(req) })),
    ...projects.map(project => ({ key: `project-${project.id}`, run: () => onProject(project.id) })),
  ]
  const clampedIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : -1
  const activeKey = clampedIndex >= 0 ? entries[clampedIndex].key : ''
  const entryIndexByKey = new Map(entries.map((entry, idx) => [entry.key, idx]))

  function executeEntry(entry?: PaletteEntry): void {
    if (!entry) return
    onClose()
    entry.run()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (!entries.length || event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex(prev => (prev + 1) % entries.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(prev => (prev - 1 + entries.length) % entries.length)
    } else if (event.key === 'Enter' && clampedIndex >= 0) {
      event.preventDefault()
      executeEntry(entries[clampedIndex])
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent size="lg" scroll="inside" showCloseButton={false}
        className="sm:max-w-[36rem] overflow-hidden p-0"
        onEscapeKeyDown={event => {
          if (event.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }}>
        <DialogHeader className="sr-only">
          <DialogTitle>{t('命令面板与搜索')}</DialogTitle>
          <DialogDescription>{t('跨版本查找需求、项目或执行快捷操作')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-0 p-0">
          <Autocomplete.Filter inputValue={query} onInputChange={next => { setQuery(next); setActiveIndex(0) }}>
            <div className="border-b border-separator px-3.5 py-2">
              <PickerSearchField bare label={t('搜索全部版本、项目或命令')} placeholder={t('输入 RM-编号、需求、项目或命令')}
                autoFocus onKeyDown={handleKeyDown} />
            </div>
            <ListBox render={renderScrollViewport} aria-label={t('命令与搜索结果')}
              className="workspace-list max-h-[52dvh] px-2 py-2 [&_.list-box-item]:outline-none [&_.list-box-item:hover]:bg-default/55"
              renderEmptyState={() => query.trim()
                ? t('没有匹配的需求、项目或命令')
                : data.requirements.length === 0 ? t('还没有需求') : t('暂无匹配结果')}>
              {actions.length > 0 && (
                <ListBox.Section>
                  <Header>{t('快捷操作')}</Header>
                  {actions.map(action => {
                    const ActionIcon = action.Icon
                    const active = activeKey === action.id
                    return (
                      <ListBox.Item key={action.id} id={action.id} textValue={action.label}
                        className={cn(active && 'bg-default/75')}
                        onHoverChange={hovered => { if (hovered) setActiveIndex(entryIndexByKey.get(action.id) ?? 0) }}
                        onAction={() => executeEntry({ key: action.id, run: action.run })}>
                        <ActionIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                        <Label className="min-w-0 flex-1 truncate">{action.label}</Label>
                        {action.shortcut && <Kbd>{action.shortcut}</Kbd>}
                      </ListBox.Item>
                    )
                  })}
                </ListBox.Section>
              )}
              {businessLines.length > 0 && onDirection && (
                <ListBox.Section>
                  <Header>{t('业务线')}</Header>
                  {businessLines.map(line => {
                    const itemKey = `dir-${line.name}`
                    const active = activeKey === itemKey
                    return (
                      <ListBox.Item key={itemKey} id={itemKey} textValue={line.name}
                        className={cn(active && 'bg-default/75')}
                        onHoverChange={hovered => { if (hovered) setActiveIndex(entryIndexByKey.get(itemKey) ?? 0) }}
                        onAction={() => executeEntry({ key: itemKey, run: () => onDirection(line.name) })}>
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <DirectionDot direction={line.name} toneId={line.tone} />
                          <Label className="min-w-0 flex-1 truncate">{line.name}</Label>
                        </div>
                        <span className="shrink-0 font-mono text-xs tabular-nums text-muted">
                          {line.open} {t('进行中 ·')} {line.total}
                        </span>
                      </ListBox.Item>
                    )
                  })}
                </ListBox.Section>
              )}
              {requirements.length > 0 && (
                <ListBox.Section>
                  <Header>{query ? t('需求') : t('最近更新的需求')}</Header>
                  {requirements.map(req => {
                    const itemKey = `req-${req.id}`
                    const active = activeKey === itemKey
                    return (
                      <ListBox.Item key={req.id} id={itemKey} textValue={`${req.key} ${req.title}`}
                        className={cn(active && 'bg-default/75')}
                        onHoverChange={hovered => { if (hovered) setActiveIndex(entryIndexByKey.get(itemKey) ?? 0) }}
                        onAction={() => executeEntry({ key: itemKey, run: () => onRequirement(req) })}>
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <StateGlyph state={req.state} className="size-3.5 shrink-0" />
                          <IssueKeyBadge issueKey={req.key} />
                          {req.direction && <DirectionBadge direction={normalizeDirectionName(req.direction)} className="shrink-0 max-w-28" />}
                          <Label className="min-w-0 flex-1 truncate" title={req.title}>{req.title}</Label>
                        </div>
                        <span className="max-w-44 shrink-0 truncate font-mono text-xs text-muted">
                          {versionNames.get(req.versionId)}
                        </span>
                      </ListBox.Item>
                    )
                  })}
                </ListBox.Section>
              )}
              {projects.length > 0 && (
                <ListBox.Section>
                  <Header>{t('项目')}</Header>
                  {projects.map(project => {
                    const itemKey = `project-${project.id}`
                    const active = activeKey === itemKey
                    return (
                      <ListBox.Item key={project.id} id={itemKey} textValue={project.name}
                        className={cn(active && 'bg-default/75')}
                        onHoverChange={hovered => { if (hovered) setActiveIndex(entryIndexByKey.get(itemKey) ?? 0) }}
                        onAction={() => executeEntry({ key: itemKey, run: () => onProject(project.id) })}>
                        <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                        <Label className="min-w-0 flex-1 truncate">{project.name}</Label>
                      </ListBox.Item>
                    )
                  })}
                </ListBox.Section>
              )}
            </ListBox>
          </Autocomplete.Filter>
          <div className="flex items-center justify-between gap-3 border-t border-separator bg-[var(--surface-lane)] px-3.5 py-2 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Kbd className="text-[10px]">↑↓</Kbd>{t('选择')}
              <span aria-hidden="true" className="opacity-50">·</span>
              <Kbd className="text-[10px]">↵</Kbd>{t('打开')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Kbd className="text-[10px]">Esc</Kbd>{t('关闭')}
            </span>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}