import type { CollabSession } from './types'

export function activeSession(sessions: CollabSession[], requirementId: number, workflowId: number) {
  return sessions.find(s => s.requirementId === requirementId && s.workflowId === workflowId &&
    ['running', 'blocked', 'failed'].includes(s.status))
}

type Ledger = {
  list(): Promise<CollabSession[]>
  offline(): boolean
}

export async function openOrCreate(ledger: Ledger, requirementId: number, workflowId: number,
  create: () => Promise<CollabSession>) {
  async function existing() {
    const sessions = await ledger.list()
    const session = activeSession(sessions, requirementId, workflowId)
    return session && { session, sessions }
  }

  const current = await existing()
  if (current) return current
  if (ledger.offline()) throw Error('本机离线，连接恢复后才能创建协作')
  try {
    return { session: await create(), sessions: undefined }
  } catch (error) {
    // A different window or another member may have created the session
    // after our first read. Never take its execution lease on this path.
    if (!(error instanceof Error) || !error.message.includes('[COLLAB_ACTIVE]')) throw error
    const winner = await existing()
    if (!winner) throw error
    return winner
  }
}
