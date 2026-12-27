import { locked } from '../planning/web'
import type { LedgerCommand, LedgerRecord } from './ledger'
import { activeSession } from './launch'

export function webLedger<T extends LedgerRecord>(key: string) {
  type Row = { snapshot: T, token?: string, owner?: string, expires?: number }
  return (cmd: LedgerCommand<T>) => locked(() => {
    const rows: Row[] = JSON.parse(localStorage.getItem(key) ?? '[]')
    const now = Date.now()
    if (cmd.action === 'list') {
      return rows.map(({ snapshot, owner, expires }) => {
        if (!expires || expires <= now) return snapshot
        return { ...snapshot, lease: {
          owner: owner ?? '', stage: snapshot.stages[snapshot.stageIndex]?.title, expiresAt: new Date(expires).toISOString(),
        } }
      })
    }
    const row = rows.find(r => r.snapshot.id === cmd.id)
    const active = row?.expires && row.expires > now
    if (active && (cmd.action === 'acquire' || row.token !== cmd.token)) {
      throw new Error(row.owner + ' 正在本机执行' + row.snapshot.stages[row.snapshot.stageIndex]?.title)
    }
    if (cmd.action !== 'acquire' && (cmd.token || cmd.action !== 'save') && !active) {
      throw new Error('协作执行租约已过期')
    }
    if (cmd.revision !== undefined && (row?.snapshot.revision ?? 0) !== cmd.revision) {
      throw new Error('协作版本冲突，请对照最新版本后合并')
    }
    if (cmd.action === 'save' && cmd.snapshot) {
      const snapshot = { ...cmd.snapshot, revision: cmd.snapshot.revision + 1 }
      if ((!row || row.snapshot.status === 'completed') && snapshot.status !== 'completed' &&
        activeSession(rows.map(item => item.snapshot), snapshot.requirementId, snapshot.workflowId))
        throw Error('[COLLAB_ACTIVE] 此需求和编排已有进行中的协作')
      if (row) row.snapshot = snapshot
      else rows.push({ snapshot })
    } else if (row && cmd.action === 'release') {
      delete row.token
      delete row.owner
      delete row.expires
    } else if (row) {
      if (cmd.action === 'acquire') {
        row.owner = cmd.owner
        row.token = cmd.token
      }
      row.expires = now + 90000
    }
    localStorage.setItem(key, JSON.stringify(rows))
    return []
  })
}
