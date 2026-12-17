'use client'

import { generation, scopeKey } from './cloud/scope'
import { useTeamStore } from './cloud/team-store'
import { create } from 'zustand'
import { WorkspaceAdapter } from './workspace-adapter'

interface NoteDrafts {
  noteDrafts: Record<number, string>
  setNoteDraft: (id: number, text: string) => void
  savingNotes: Set<number>
  saveNote: (id: number, text: string) => Promise<void>
}

export const useNoteDrafts = create<NoteDrafts>((set, get) => ({
  noteDrafts: {},
  setNoteDraft(id, text) {
    set(state => {
      const noteDrafts = { ...state.noteDrafts }
      if (text) noteDrafts[id] = text
      else delete noteDrafts[id]
      return { noteDrafts }
    })
  },
  savingNotes: new Set(),
  async saveNote(id, text) {
    if (!text.trim() || get().savingNotes.has(id)) return
    set(state => ({ savingNotes: new Set(state.savingNotes).add(id) }))
    const token = generation()
    try {
      await WorkspaceAdapter.addNote(id, text)
      if (token === generation() && get().noteDrafts[id] === text) get().setNoteDraft(id, '')
    } finally {
      if (token === generation()) set(state => {
        const savingNotes = new Set(state.savingNotes)
        savingNotes.delete(id)
        return { savingNotes }
      })
    }
  },
}))

const drafts = new Map<string, Record<number, string>>()
useTeamStore.subscribe((next, prev) => {
  if (scopeKey(next) === scopeKey(prev)) return
  drafts.set(scopeKey(prev), useNoteDrafts.getState().noteDrafts)
  useNoteDrafts.setState({ noteDrafts: drafts.get(scopeKey(next)) ?? {}, savingNotes: new Set() })
})
