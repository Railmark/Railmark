import { useRef, useState } from 'react'
import { isDesktopRuntime } from '../../lib/cloud/runtime'
import type { Delivery, Project, Requirement, SaveRequirementInput } from '../../lib/mygo'
import { readableError } from '../../lib/utils'
import { isCloudWorkspaceActive } from '../../lib/workspace-adapter'
import { fromDelivery } from './link-draft'
import type { LinkDraft } from './link-draft'

export type RequirementFieldsDraft = Omit<SaveRequirementInput, 'projects'>

export function useRequirementDraft(versionId: number, projects: Project[], requirement?: Requirement, initialDirection = '') {
  const toDraftLink = (delivery: Delivery) => fromDelivery(
    delivery,
    projects.find(p => p.id === delivery.projectId)?.branchPrefix ?? '',
  )
  const [draft, setDraft] = useState<RequirementFieldsDraft>(() => requirement ?? {
    id: 0, versionId, parentId: 0, title: '', category: 'business', direction: initialDirection, state: 'todo',
    priority: 'none', assignee: '', labels: [],
    background: '', implementation: '', scope: '', acceptance: '', sourceUrl: '',
  })
  const [links, setLinks] = useState<LinkDraft[]>(() => requirement?.projects.map(toDraftLink) ?? [])
  const [initial, setInitial] = useState(() => ({ draft, links }))
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')

  function reset(requirement: Requirement): void {
    const currentLinks = requirement.projects.map(toDraftLink)
    setDraft(requirement)
    setLinks(currentLinks)
    setInitial({ draft: requirement, links: currentLinks })
    setError('')
  }

  function update(changes: Partial<RequirementFieldsDraft>): void {
    setDraft(current => ({ ...current, ...changes }))
  }

  function setProjects(items: LinkDraft[]): void {
    setLinks(items)
    setError('')
  }

  async function save(
    commit: (input: SaveRequirementInput) => Promise<number>,
    requireProject = isDesktopRuntime() && !isCloudWorkspaceActive(),
  ): Promise<number | undefined> {
    if (pending.current) return
    if (requireProject && draft.parentId === 0 && !links.length) {
      setError(projects.length
        ? '请点击「关联已有」选择项目，或点击「导入目录」，为需求添加一个本地目录。'
        : '请在前端或后端导入一个本地目录。')
      document.getElementById('request-projects')?.focus()
      return
    }
    pending.current = true
    setBusy(true)
    setError('')
    try {
      return await commit({ ...draft, projects: links })
    } catch (error) {
      setError(readableError(error))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const dirty = JSON.stringify({ draft, links }) !== JSON.stringify(initial)
  return { draft, links, initialState: initial.draft.state, update, setProjects, reset, busy, dirty, error, save }
}
