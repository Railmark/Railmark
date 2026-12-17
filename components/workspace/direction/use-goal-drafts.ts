import { useState } from 'react'
import { scopeKey } from '../../../lib/cloud/scope'
import type { Goal } from '../../../lib/planning/types'

export interface GoalDraft extends Goal {
  revision: number
  original?: Goal
}

type Drafts = Record<string, GoalDraft>
const memory = new Map<string, Drafts>()

export function cellKey(line: number, version: number) {
  return line + ':' + version
}

export function sameGoal(left?: Goal, right?: Goal) {
  return left?.goal === right?.goal && left?.ownerId === right?.ownerId
}

function read(key: string): Drafts {
  if (memory.has(key)) return memory.get(key)!
  try {
    const entries: Drafts = JSON.parse(sessionStorage.getItem(key) || '{}')
    return Object.fromEntries(Object.entries(entries).filter(([id, item]) =>
      item && id === cellKey(item.businessLineId, item.versionId) &&
      typeof item.goal === 'string' && Number.isSafeInteger(item.revision)))
  } catch {
    return {}
  }
}

// Session storage keeps work private to the editing tab. Never publish a draft via the workspace adapter.
export function useGoalDrafts() {
  const key = 'railmark.goal-drafts.v1:' + scopeKey()
  const [drafts, setDrafts] = useState(() => read(key))

  function update(cell: string, next?: GoalDraft) {
    const values = { ...read(key) }
    if (next) values[cell] = next
    else delete values[cell]
    try {
      if (Object.keys(values).length) sessionStorage.setItem(key, JSON.stringify(values))
      else sessionStorage.removeItem(key)
      memory.delete(key)
    } catch {
      memory.set(key, values)
    }
    setDrafts(values)
  }
  return { drafts, update }
}
