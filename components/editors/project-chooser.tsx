'use client'

import { renderScrollViewport } from '../ui/scroll-area'
import { t } from '@/lib/i18n'
import { Autocomplete } from '@heroui/react/autocomplete'
import { Chip } from '@heroui/react/chip'
import { Description } from '@heroui/react/description'
import { Header } from '@heroui/react/header'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { useFilter } from '@heroui/react/rac'
import type { DirectoryPreview, Project } from '@/lib/mygo'
import { linkKey } from './link-draft'
import type { Group } from '@/lib/types'
import { PickerSearchField } from '../ui/picker-search-field'

export function ProjectChooser({ projects, preferredIds, linkedPaths, onChoose, label, group }: {
  projects: Project[]
  preferredIds: ReadonlySet<number>
  linkedPaths: ReadonlySet<string>
  onChoose: (preview: DirectoryPreview, defaultBaseBranch?: string, branchPrefix?: string) => void
  label: string
  group?: Group
}) {
  const { contains } = useFilter({ sensitivity: 'base' })
  const isPreferred = (project: Project) => preferredIds.has(project.id) || (!!group && project.defaultGroup === group)
  const groups = [
    { title: t('推荐{0}项目', label), projects: projects.filter(isPreferred) },
    { title: t('其他项目'), projects: projects.filter(project => !isPreferred(project)) },
  ]
  const hasPreferred = groups[0].projects.length > 0

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <Autocomplete.Filter filter={contains}>
        <PickerSearchField autoFocus label={t('筛选{0}项目', label)} placeholder={t('搜索项目名或本地目录')} />
        <ListBox render={renderScrollViewport} aria-label={t('{0}已有项目', label)} className="max-h-48"
          renderEmptyState={() => projects.length ? t('没有匹配的项目') : t('项目库为空，请先导入目录')}>
          {groups.filter(g => g.projects.length > 0).map(g => (
            <ListBox.Section key={g.title}>
              <Header>{hasPreferred ? g.title : t('项目')}</Header>
              {g.projects.flatMap(project => project.directories.map(dir => {
                const key = linkKey({ ...dir, directoryId: dir.id })
                const linked = linkedPaths.has(key)
                return (
                  <ListBox.Item key={key} id={key} textValue={`${project.name} ${dir.path}`}
                    isDisabled={linked} onAction={() => onChoose({
                      directoryId: dir.id, projectId: project.id, name: project.name, path: dir.path, remote: dir.remote, branch: '',
                    }, project.defaultBaseBranch, project.branchPrefix)}>
                    <div className="min-w-0 flex-1">
                      <Label className="block max-w-full wrap-anywhere">{project.name}</Label>
                      <Description className="block wrap-anywhere">{dir.path}</Description>
                    </div>
                    {linked && <Chip size="sm" variant="soft">{t('已关联')}</Chip>}
                  </ListBox.Item>
                )
              }))}
            </ListBox.Section>
          ))}
        </ListBox>
      </Autocomplete.Filter>
    </div>
  )
}
