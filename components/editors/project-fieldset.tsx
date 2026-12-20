'use client'

import { t } from '../../lib/i18n'
import { FolderOpen, Link2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { GROUPS } from '../../lib/constants'
import { Desk } from '../../lib/mygo'
import type { DirectoryPreview, Project, Requirement } from '../../lib/mygo'
import type { Group } from '../../lib/types'
import { readableError } from '../../lib/utils'
import { isLocalGitAvailable } from '../../lib/workspace-adapter'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { FieldDescription } from '../ui/field'
import { ErrorLine } from '../ui/form-parts'
import { fromPreview, linkKey } from './link-draft'
import type { LinkDraft } from './link-draft'
import { ProjectChooser } from './project-chooser'
import { ProjectLinkFields } from './project-link-fields'

export function ProjectFieldset({ projects, requirements, links, onChange, error, missing }: {
  projects: Project[]
  requirements: Requirement[]
  links: LinkDraft[]
  onChange: (links: LinkDraft[]) => void
  error: string
  missing?: boolean
}) {
  const [choosing, setChoosing] = useState<Group>()
  const [picking, setPicking] = useState<Group>()
  const [groupError, setGroupError] = useState<{ group: Group, text: string }>()
  const chooserTrigger = useRef<HTMLButtonElement>(null)

  function closeChooser(): void {
    chooserTrigger.current?.focus({ preventScroll: true })
    chooserTrigger.current = null
    setChoosing(undefined)
  }

  function link(preview: DirectoryPreview, group: Group, defaultBaseBranch?: string, branchPrefix?: string): void {
    if (links.some(item => item.group === group && linkKey(item) === linkKey(preview))) {
      setGroupError({ group, text: t('该目录已关联到当前分组') })
      return
    }
    const matched = projects.find(p => p.id === preview.projectId)
    const base = defaultBaseBranch ?? matched?.defaultBaseBranch ?? ''
    const prefix = branchPrefix ?? matched?.branchPrefix ?? ''
    onChange([...links, fromPreview(preview, group, base, prefix)])
    closeChooser()
    setGroupError(undefined)
  }

  async function pick(group: Group): Promise<void> {
    if (picking) return
    setPicking(group)
    setGroupError(undefined)
    try {
      const preview = await Desk.pickDirectory()
      if (preview.path) link(preview, group)
    } catch (error) {
      setGroupError({ group, text: readableError(error) })
    } finally {
      setPicking(undefined)
    }
  }

  function previouslyUsed(group: Group): Set<number> {
    return new Set(requirements.flatMap(requirement => requirement.projects
      .filter(project => project.group === group)
      .map(project => project.projectId)))
  }

  return (
    <section aria-labelledby="request-projects" aria-describedby="request-projects-hint">
      <div className="mb-2">
        <div className="mb-1 flex items-center gap-2">
          <h3 id="request-projects" tabIndex={-1} className="text-sm font-semibold">{t('关联项目')}</h3>

        </div>
        <FieldDescription id="request-projects-hint" role="status" className={missing && !links.length ? 'text-danger' : undefined}>
          {links.length ? t('已关联 {0} 个目录', links.length) : t('可在确定交付范围后再关联项目。')}
        </FieldDescription>
      </div>
      <Card variant="default" className="gap-0 divide-y divide-border/70 overflow-hidden border border-border/70 p-0 shadow-none">
        {GROUPS.map(group => (
          <section key={group.id} aria-label={group.label} className="px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <h4 className="text-sm font-medium">{group.label}</h4>
              <div className="flex flex-wrap gap-1">
                {projects.length > 0 && (
                  <Button type="button" variant="ghost" size="sm" aria-label={t('{0}关联已有项目', group.label)}
                    aria-expanded={choosing === group.id} disabled={!!picking}
                    onClick={event => {
                      chooserTrigger.current = event.currentTarget
                      if (choosing === group.id) closeChooser()
                      else setChoosing(group.id)
                    }}>
                    <Link2 />{t('关联已有')}
                  </Button>
                )}
                {isLocalGitAvailable() && <Button type="button" variant={projects.length ? 'ghost' : 'secondary'} size="sm" aria-label={t('{0}导入目录', group.label)}
                  disabled={!!picking} isPending={picking === group.id} onClick={() => void pick(group.id)}>
                  {picking !== group.id && <FolderOpen />}{picking === group.id ? t('导入中…') : t('导入目录')}
                </Button>}
              </div>
            </div>
            <div className="space-y-2 pt-2 empty:hidden">
              {choosing === group.id && (
                <div data-editor-picker onKeyDown={event => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
                  event.stopPropagation()
                  closeChooser()
                }}>
                  <ProjectChooser projects={projects} preferredIds={previouslyUsed(group.id)}
                    linkedPaths={new Set(links.filter(item => item.group === group.id).map(linkKey))}
                    onChoose={(preview, base, prefix) => link(preview, group.id, base, prefix)} label={group.label} group={group.id} />
                </div>
              )}
              <ErrorLine message={groupError?.group === group.id ? groupError.text : ''} />
              {links.filter(item => item.group === group.id).map(item => (
                <ProjectLinkFields key={item.draftId} link={item} invalid={error.includes(item.path)}
                  onChange={updated => onChange(links.map(row => row.draftId === item.draftId ? updated : row))}
                  onRemove={() => onChange(links.filter(row => row.draftId !== item.draftId))} />
              ))}
            </div>
          </section>
        ))}
      </Card>
    </section>
  )
}
