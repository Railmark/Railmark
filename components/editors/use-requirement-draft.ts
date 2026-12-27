import { t } from '@/lib/i18n'
import { useRef, useState } from 'react'
import { useBusinessLines } from '@/lib/business-lines'
import type { Delivery, Project, Requirement, SaveRequirementInput } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { fromDelivery } from './link-draft'
import type { LinkDraft } from './link-draft'

export type RequirementFieldsDraft = Omit<SaveRequirementInput, 'projects'>

export function useRequirementDraft(versionId: number, projects: Project[], requirement?: Requirement, initialDirection = '', initialSquadId = 0,
  defaults?: Partial<Pick<RequirementFieldsDraft, 'state' | 'priority' | 'category' | 'assignee' | 'assigneeActorId' | 'businessLineId' | 'plannedDate' | 'bodyDocument'>>,
  restored?: { draft: RequirementFieldsDraft, links: LinkDraft[] }) {
  const toDraftLink = (delivery: Delivery) => fromDelivery(
    delivery,
    projects.find(p => p.id === delivery.projectId)?.branchPrefix ?? '',
  )
  const [initial, setInitial] = useState<{ draft: RequirementFieldsDraft, links: LinkDraft[] }>(() => ({ draft: requirement ?? {
    id: 0, versionId, parentId: 0, title: '', category: 'business', direction: initialDirection, state: 'todo',
    priority: 'none', assignee: '', labels: [], squadId: initialSquadId, workflowId: 0,
    businessLineId: useBusinessLines.getState().catalog.find(l => l.name === initialDirection && !l.archivedAt)?.id ?? 0,
    background: '', implementation: '', scope: '', acceptance: '', sourceUrl: '', ...defaults,
  }, links: requirement?.projects.map(toDraftLink) ?? [] }))
  const [draft, setDraft] = useState(restored?.draft ?? initial.draft)
  const [links, setLinks] = useState(restored?.links ?? initial.links)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')

  function reset(requirement: Requirement, snapshot?: typeof initial & { initial: typeof initial }): void {
    const currentLinks = requirement.projects.map(toDraftLink)
    setDraft(snapshot?.draft ?? requirement)
    setLinks(snapshot?.links ?? currentLinks)
    setInitial(snapshot?.initial ?? { draft: requirement, links: currentLinks })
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
  ): Promise<number | undefined> {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      for(const link of links) {
        if(link.pushTarget.trim().startsWith('origin/') && !initial.links.some(old=>old.draftId===link.draftId&&old.pushTarget===link.pushTarget))
          throw new Error(t('请在项目的推送目标中明确选择分支名'))
      }
      return await commit({ ...draft, projects: links })
    } catch (error) {
      setError(readableError(error))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const currentLinks = () => requirement?.projects.map(toDraftLink) ?? []
  const dirty = JSON.stringify({ draft, links }) !== JSON.stringify(initial)
  return { draft, links, initial, update, setProjects, reset, busy, dirty, error, save, currentLinks }
}
