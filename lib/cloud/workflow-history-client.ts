import type { Checkpoint } from '../orchestration/checkpoint'
import { ensureCurrent } from './scope'
import { getSupabase } from './supabase-client'
import { serializeCloudWorkflowRecord } from './workflow-record-schema'

export interface ArchiveSummary { archiveId: number, importedAt: string }
export interface WorkflowArchiveReader {
  list(before?: number): Promise<ArchiveSummary[]>
  read(id: number): Promise<Checkpoint>
}
export interface WorkflowArchiveClient extends WorkflowArchiveReader {
  importArchive(record: Checkpoint): Promise<ArchiveSummary>
}
export function cloudWorkflowHistory(teamId: number, key: string, token: number, decode: (raw: string) => Checkpoint): WorkflowArchiveClient {
  async function rpc(fn: string, args: Record<string, unknown>) {
    ensureCurrent(token)
    const { data, error } = await getSupabase().rpc(fn, { p_team_id: teamId, p_key: key, ...args }).abortSignal(AbortSignal.timeout(8000))
    ensureCurrent(token)
    if (error) throw Error(error.message)
    return data
  }
  function summary(data: ArchiveSummary) {
    if (!data || !Number.isSafeInteger(data.archiveId) || data.archiveId < 1 || typeof data.importedAt !== 'string' ||
      !Number.isFinite(Date.parse(data.importedAt))) throw Error('云端历史归档响应无效')
    return { archiveId: data.archiveId, importedAt: data.importedAt }
  }
  return {
    async importArchive(record: Checkpoint) {
      const { policy, pending, previous, run } = record
      const body = serializeCloudWorkflowRecord({ policy, pending, run: run && { ...run, runId: undefined },
        previous: previous?.map(r => ({ ...r, runId: undefined })) }, false)
      return summary(await rpc('workflow_history_import', { p_body: body }))
    },
    async list(before?: number): Promise<ArchiveSummary[]> {
      const rows = await rpc('workflow_history_read', before ? { p_before: before } : {})
      if (!Array.isArray(rows) || rows.some(r => r?.trusted !== false)) throw Error('云端历史归档列表无效')
      return rows.map(summary)
    },
    async read(id: number): Promise<Checkpoint> {
      const row = await rpc('workflow_history_read', { p_archive_id: id })
      if (summary(row).archiveId !== id || row.trusted !== false || typeof row.body !== 'string') throw Error('云端历史档案无效')
      return decode(row.body)
    },
  }
}
