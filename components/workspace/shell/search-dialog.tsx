'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Autocomplete } from '@heroui/react/autocomplete'
import { Header } from '@heroui/react/header'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { Bot, FolderGit2, GitBranch, Kanban, LayoutDashboard, ListTodo, Package, Plus, Settings, User, UserCheck, Users } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { deriveBusinessLines, normalizeDirectionName, useBusinessLines } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement, Workspace } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { matchesQuery, requirementMatches } from '@/lib/workspace-data'
import type { TeamView } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { PickerSearchField } from '@/components/ui/picker-search-field'
import { OverflowTip } from '@/components/ui/tip'
import { DirectionBadge, DirectionDot } from '../shared/direction-badge'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { StateGlyph } from '../shared/status'
import { settingsTriggerId } from './use-ai-settings-route'

type PaletteEntry = { key: string, run: () => void }

export function SearchDialog({
  data, onClose, onVersion, onMyWork, onTeam, onRequirement, onDirection, onProject, onCreateRequirement, onToggleBoard, onDashboard, onProjects,
}: {
  data: Workspace
  onClose: () => void
  onRequirement: (requirement: Requirement) => void
  onDirection?: (direction: string) => void
  onVersion: (id: number) => void
  onMyWork: () => void
  onTeam: (section: TeamView) => void
  onProject: (id: number) => void
  onCreateRequirement?: () => void
  onToggleBoard?: () => void
  onDashboard?: () => void
  onProjects?: () => void
}) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const catalog = useBusinessLines(state => state.catalog)
  const squads = useTeamStore(state => state.squads)
  const actors = useTeamStore(state => state.actors)
  const workflows = useTeamStore(state => state.workflows)
  const q = query.trim()
  const matched = data.requirements.filter(req => requirementMatches(req, query))
  const requirements = (q ? matched : [...matched].sort((a, b) =>
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id - a.id)).slice(0, 12)
  const businessLines = onDirection
    ? deriveBusinessLines(data.requirements, catalog).lines
      .filter(line => !q || matchesQuery(query, line.name, line.description)).slice(0, 6)
    : []
  const projects = q ? data.projects.filter(p => matchesQuery(query, p.name, ...p.directories.map(d => d.path))).slice(0, 8) : []
  const versions = q ? data.versions.filter(v => matchesQuery(query, v.name, v.description)).slice(0, 6) : []
  const matchedSquads = q ? squads.filter(s => matchesQuery(query, s.name, s.issuePrefix)).slice(0, 6) : []
  const matchedMembers = q ? actors.filter(a => a.kind === 'human' && matchesQuery(query, a.displayName, a.email ?? '')).slice(0, 6) : []
  const matchedBots = q ? actors.filter(a => a.kind === 'bot' && matchesQuery(query, a.displayName, a.botEngine ?? '', a.botConfig?.modelOverride ?? '', a.botConfig?.roleLabel ?? '')).slice(0, 6) : []
  const matchedWorkflows = q ? workflows.filter(w => matchesQuery(query, w.name, w.description ?? '')).slice(0, 6) : []
  const versionNames = new Map(data.versions.map(version => [version.id, version.name]))

  const actions = [
    onCreateRequirement && { id: 'cmd-new-req', label: t('新建需求'), shortcut: 'C', Icon: Plus, run: onCreateRequirement },
    onToggleBoard && { id: 'cmd-toggle-board', label: t('切换列表 / 看板视图'), shortcut: 'B', Icon: Kanban, run: onToggleBoard },
    onDashboard && { id: 'cmd-dashboard', label: t('前往版本工作台'), Icon: LayoutDashboard, run: onDashboard },
    { id: 'cmd-my-work', label: t('前往我的工作'), Icon: UserCheck, run: onMyWork },
    { id: 'cmd-pool', label: t('前往需求池'), Icon: ListTodo, run: () => onVersion(0) },
    onProjects && { id: 'cmd-projects', label: t('前往本地项目'), Icon: FolderGit2, run: onProjects },
    { id: 'cmd-team-members', label: t('前往团队与成员'), Icon: Users, run: () => onTeam('team-members') },
    { id: 'cmd-team-workflow', label: t('前往编排流'), Icon: GitBranch, run: () => onTeam('team-workflow') },
    { id: 'cmd-team-bots', label: t('前往 Bot 机器'), Icon: Bot, run: () => onTeam('team-bots') },
    { id: 'cmd-settings', label: t('打开工作区设置'), Icon: Settings, run: () => document.getElementById(settingsTriggerId)?.click() },
  ].filter((item): item is { id: string, label: string, shortcut?: string, Icon: typeof Plus, run: () => void } => Boolean(item))
    .filter(item => matchesQuery(query, item.label, item.shortcut ?? ''))

  const entries: PaletteEntry[] = [
    ...actions.map(action => ({ key: action.id, run: action.run })),
    ...versions.map(v => ({ key: `ver-${v.id}`, run: () => onVersion(v.id) })),
    ...businessLines.map(line => ({ key: `dir-${line.name}`, run: () => onDirection?.(line.name) })),
    ...requirements.map(req => ({ key: `req-${req.id}`, run: () => onRequirement(req) })),
    ...projects.map(project => ({ key: `project-${project.id}`, run: () => onProject(project.id) })),
    ...matchedSquads.map(s => ({ key: `squad-${s.id}`, run: () => onTeam('team-members') })),
    ...matchedMembers.map(m => ({ key: `member-${m.id}`, run: () => onTeam('team-members') })),
    ...matchedBots.map(b => ({ key: `bot-${b.id}`, run: () => onTeam('team-bots') })),
    ...matchedWorkflows.map(w => ({ key: `wf-${w.id}`, run: () => onTeam('team-workflow') })),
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

  const itemProps = (key: string, run: () => void) => ({
    className: cn(activeKey === key && 'bg-default/75'),
    onHoverChange: (hovered: boolean) => { if (hovered) setActiveIndex(entryIndexByKey.get(key) ?? 0) },
    onAction: () => executeEntry({ key, run }),
  })

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent size="lg" scroll="inside" showCloseButton={false}
        className="sm:max-w-[36rem] overflow-hidden p-0"
        onEscapeKeyDown={event => {
          if (event.isComposing) return
          event.preventDefault(); event.stopPropagation(); onClose()
        }}>
        <DialogHeader className="sr-only">
          <DialogTitle>{t('命令面板与搜索')}</DialogTitle>
          <DialogDescription>{t('跨版本查找需求、项目或执行快捷操作')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-0 p-0">
          <Autocomplete.Filter inputValue={query} onInputChange={next => { setQuery(next); setActiveIndex(0) }}>
            <div className="border-b border-separator px-3.5 py-2 [&_input::-webkit-search-cancel-button]:hidden [&_input::-webkit-search-decoration]:hidden">
              <PickerSearchField bare label={t('搜索全部版本、项目或命令')} placeholder={t('输入 RM-编号、版本、需求、项目、成员或命令')}
                autoFocus onKeyDown={handleKeyDown} />
            </div>
            <ListBox render={renderScrollViewport} aria-label={t('命令与搜索结果')}
              className="workspace-list max-h-[52dvh] px-2 py-2 [&_.list-box-item]:outline-none [&_.list-box-item:hover]:bg-default/55"
              renderEmptyState={() => (
                <div className="flex flex-col items-center gap-2 py-6 text-xs text-muted">
                  <span>{q ? t('没有匹配的需求、项目或命令') : data.requirements.length === 0 ? t('还没有需求') : t('暂无匹配结果')}</span>
                  {q && <Button type="button" size="xs" variant="outline" className="rounded-full" onClick={() => { setQuery(''); setActiveIndex(0) }}>{t('清除搜索')}</Button>}
                </div>
              )}>
              {actions.length > 0 && (
                <ListBox.Section>
                  <Header>{t('快捷操作')}</Header>
                  {actions.map(({ id, label, shortcut, Icon, run }) => (
                    <ListBox.Item key={id} id={id} textValue={label} {...itemProps(id, run)}>
                      <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{label}</Label>
                      {shortcut && <Kbd>{shortcut}</Kbd>}
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {versions.length > 0 && (
                <ListBox.Section>
                  <Header>{t('版本')}</Header>
                  {versions.map(v => (
                    <ListBox.Item key={`ver-${v.id}`} id={`ver-${v.id}`} textValue={v.name} {...itemProps(`ver-${v.id}`, () => onVersion(v.id))}>
                      <Package aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{v.name}</Label>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {businessLines.length > 0 && onDirection && (
                <ListBox.Section>
                  <Header>{t('业务线')}</Header>
                  {businessLines.map(line => (
                    <ListBox.Item key={`dir-${line.name}`} id={`dir-${line.name}`} textValue={line.name} {...itemProps(`dir-${line.name}`, () => onDirection(line.name))}>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <DirectionDot direction={line.name} toneId={line.tone} />
                        <Label className="min-w-0 flex-1 truncate">{line.name}</Label>
                      </div>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{line.open} {t('进行中 ·')} {line.total}</span>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {requirements.length > 0 && (
                <ListBox.Section>
                  <Header>{q ? t('需求') : t('最近更新的需求')}</Header>
                  {requirements.map(req => (
                    <ListBox.Item key={req.id} id={`req-${req.id}`} textValue={`${req.key} ${req.title}`} {...itemProps(`req-${req.id}`, () => onRequirement(req))}>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <StateGlyph state={req.state} className="size-3.5 shrink-0" />
                        <IssueKeyBadge issueKey={req.key} />
                        {req.direction && <DirectionBadge direction={normalizeDirectionName(req.direction)} className="max-w-28 shrink-0" />}
                        <Label className="min-w-0 flex-1"><OverflowTip as="span" className="block max-w-full" text={req.title} /></Label>
                      </div>
                      <span className="max-w-44 shrink-0 truncate font-mono text-xs text-muted">{versionNames.get(req.versionId)}</span>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {projects.length > 0 && (
                <ListBox.Section>
                  <Header>{t('项目')}</Header>
                  {projects.map(p => (
                    <ListBox.Item key={`project-${p.id}`} id={`project-${p.id}`} textValue={p.name} {...itemProps(`project-${p.id}`, () => onProject(p.id))}>
                      <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{p.name}</Label>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {matchedSquads.length > 0 && (
                <ListBox.Section>
                  <Header>{t('小团队')}</Header>
                  {matchedSquads.map(s => (
                    <ListBox.Item key={`squad-${s.id}`} id={`squad-${s.id}`} textValue={`${s.issuePrefix} ${s.name}`} {...itemProps(`squad-${s.id}`, () => onTeam('team-members'))}>
                      <Users aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{s.name}</Label>
                      <span className="font-mono text-[11px] text-muted">{s.issuePrefix}</span>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {matchedMembers.length > 0 && (
                <ListBox.Section>
                  <Header>{t('成员')}</Header>
                  {matchedMembers.map(m => (
                    <ListBox.Item key={`member-${m.id}`} id={`member-${m.id}`} textValue={m.displayName} {...itemProps(`member-${m.id}`, () => onTeam('team-members'))}>
                      <User aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{m.displayName}</Label>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {matchedBots.length > 0 && (
                <ListBox.Section>
                  <Header>{t('Bot 机器')}</Header>
                  {matchedBots.map(b => (
                    <ListBox.Item key={`bot-${b.id}`} id={`bot-${b.id}`} textValue={b.displayName} {...itemProps(`bot-${b.id}`, () => onTeam('team-bots'))}>
                      <Bot aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{b.displayName}</Label>
                      <span className="truncate font-mono text-[11px] text-muted">{b.botEngine}</span>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {matchedWorkflows.length > 0 && (
                <ListBox.Section>
                  <Header>{t('编排流')}</Header>
                  {matchedWorkflows.map(w => (
                    <ListBox.Item key={`wf-${w.id}`} id={`wf-${w.id}`} textValue={w.name} {...itemProps(`wf-${w.id}`, () => onTeam('team-workflow'))}>
                      <GitBranch aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      <Label className="min-w-0 flex-1 truncate">{w.name}</Label>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
            </ListBox>
          </Autocomplete.Filter>
          <div className="flex items-center justify-between gap-3 border-t border-separator bg-[var(--surface-lane)] px-3.5 py-2 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Kbd className="text-[10px]">↑↓</Kbd>{t('选择')}<span aria-hidden="true" className="opacity-50">·</span><Kbd className="text-[10px]">↵</Kbd>{t('打开')}
            </span>
            <span className="inline-flex items-center gap-1.5"><Kbd className="text-[10px]">Esc</Kbd>{t('关闭')}</span>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
