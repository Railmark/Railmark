import type { Requirement } from './mygo'

export interface SourceGroup {
  key: string
  label: string
  state?: string
  items: Requirement[]
}

export interface RequirementSource {
  label: string
  groups: Array<Omit<SourceGroup, 'items'> & { ids: number[] }>
}

export type OpenSource = (item: Requirement, groups: SourceGroup[], onReturn?: (id: number) => void) => void

export function requirementSource(label: string, groups: SourceGroup[]): RequirementSource {
  return {
    label,
    groups: groups.map(({ key, label, state, items }) => ({ key, label, state, ids: items.map(item => item.id) })),
  }
}
