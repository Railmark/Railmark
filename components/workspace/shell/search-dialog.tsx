'use client'

import { Autocomplete } from '@heroui/react/autocomplete'
import { Header } from '@heroui/react/header'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { useState } from 'react'
import type { Requirement, Workspace } from '../../../lib/mygo'
import { matchesQuery, requirementMatches } from '../../../lib/workspace-data'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog'
import { Kbd } from '../../ui/kbd'
import { PickerSearchField } from '../../ui/picker-search-field'
import { IssueKeyBadge } from '../shared/issue-key-badge'

export function SearchDialog({
  data, onClose, onRequirement, onProject, onCreateRequirement, onToggleBoard, onDashboard, onProjects,
}: {
  data: Workspace
  onClose: () => void
  onRequirement: (requirement: Requirement) => void
  onProject: (id: number) => void
  onCreateRequirement?: () => void
  onToggleBoard?: () => void
  onDashboard?: () => void
  onProjects?: () => void
}) {
  const [query, setQuery] = useState('')
  const matched = data.requirements.filter(req => requirementMatches(req, query))
  // 列表按创建顺序固定排列；无关键词时这里单独按更新时间取最近更新的需求。
  const requirements = (query.trim() ? matched : [...matched].sort((a, b) =>
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id - a.id)).slice(0, 12)
  const projects = query.trim() ? data.projects.filter(p => matchesQuery(query, p.name, ...p.directories.map(d => d.path))).slice(0, 8) : []
  const versionNames = new Map(data.versions.map(version => [version.id, version.name]))

  const actions = [
    onCreateRequirement && { id: 'cmd-new-req', label: '新建需求', shortcut: 'C', run: onCreateRequirement },
    onToggleBoard && { id: 'cmd-toggle-board', label: '切换列表 / 看板视图', shortcut: 'B', run: onToggleBoard },
    onDashboard && { id: 'cmd-dashboard', label: '前往版本总览', run: onDashboard },
    onProjects && { id: 'cmd-projects', label: '前往本地项目库', run: onProjects },
  ].filter((item): item is { id: string, label: string, shortcut?: string, run: () => void } => Boolean(item))
    .filter(item => matchesQuery(query, item.label, item.shortcut ?? ''))

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent size="lg" scroll="inside" showCloseButton={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>命令面板与搜索</DialogTitle>
          <DialogDescription>跨版本查找需求、项目或执行快捷操作</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid grid-cols-1 gap-3">
          <Autocomplete.Filter inputValue={query} onInputChange={setQuery}>
            <PickerSearchField label="搜索全部版本、项目或命令" placeholder="输入 RM-编号、需求、项目或命令" autoFocus />
            <ListBox aria-label="命令与搜索结果" className="max-h-[55dvh] overflow-y-auto scrollbar"
              renderEmptyState={() => query.trim()
                ? '没有匹配的需求、项目或命令'
                : data.requirements.length === 0 ? '还没有需求' : '暂无匹配结果'}>
              {actions.length > 0 && (
                <ListBox.Section>
                  <Header>快捷操作</Header>
                  {actions.map(action => (
                    <ListBox.Item key={action.id} id={action.id} textValue={action.label}
                      onAction={() => { onClose(); action.run() }}>
                      <Label className="min-w-0 flex-1">{action.label}</Label>
                      {action.shortcut && <Kbd>{action.shortcut}</Kbd>}
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {requirements.length > 0 && (
                <ListBox.Section>
                  <Header>{query ? '需求' : '最近更新的需求'}</Header>
                  {requirements.map(req => (
                    <ListBox.Item key={req.id} id={`req-${req.id}`} textValue={`${req.key} ${req.title}`}
                      onAction={() => { onClose(); onRequirement(req) }}>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <IssueKeyBadge issueKey={req.key} />
                        <Label className="min-w-0 flex-1 wrap-anywhere">{req.title}</Label>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-muted">{versionNames.get(req.versionId)}</span>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
              {projects.length > 0 && (
                <ListBox.Section>
                  <Header>项目</Header>
                  {projects.map(project => (
                    <ListBox.Item key={project.id} id={`project-${project.id}`} textValue={project.name}
                      onAction={() => { onClose(); onProject(project.id) }}>
                      <Label className="min-w-0 wrap-anywhere">{project.name}</Label>
                    </ListBox.Item>
                  ))}
                </ListBox.Section>
              )}
            </ListBox>
          </Autocomplete.Filter>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
