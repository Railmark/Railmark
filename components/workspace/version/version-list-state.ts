'use client'

import { create } from 'zustand'

export type VersionViewMode = 'list' | 'board' | 'calendar' | 'scope' | 'staffing'
export type VersionGroupBy = 'membership' | 'state' | 'priority' | 'direction' | 'squad'

export const emptyVersionFilters = {
  query: '',
  targetVersionId: -1,
  actorId: 0,
  dateStatus: 'all',
  waiting: false,
  projectId: 0,
  direction: 'all',
  squadId: 0,
  state: 'all',
  priority: 'all',
  category: 'all',
  showIssues: false,
  showAllBoardColumns: false,
  viewMode: 'list' as VersionViewMode,
  groupBy: 'state' as VersionGroupBy,
}

export const poolFilters = { ...emptyVersionFilters, groupBy: 'membership' as VersionGroupBy, state: 'open' }

export type VersionFilters = typeof emptyVersionFilters
type OpenRows = Record<number, boolean>

export const emptyOpenRows: OpenRows = {}

interface VersionLists {
  filters: Partial<Record<number, VersionFilters>>
  openRows: Partial<Record<number, OpenRows>>
  setFilters: (versionId: number, filters: VersionFilters) => void
  setOpen: (versionId: number, requirementId: number, open: boolean) => void
  removeVersion: (versionId: number) => void
}

export const useVersionLists = create<VersionLists>(set => ({
  filters: {},
  openRows: {},
  setFilters: (versionId, filters) => set(state => ({
    filters: { ...state.filters, [versionId]: filters },
  })),
  setOpen: (versionId, requirementId, open) => set(state => ({
    openRows: { ...state.openRows, [versionId]: { ...state.openRows[versionId], [requirementId]: open } },
  })),
  removeVersion: versionId => set(state => {
    const filters = { ...state.filters }
    const openRows = { ...state.openRows }
    delete filters[versionId]
    delete openRows[versionId]
    return { filters, openRows }
  }),
}))
