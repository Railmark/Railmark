import type { Checkpoint } from './checkpoint'
import type { WorkflowMigrationStatus, WorkflowRecordBackend, WorkflowRecordResult } from './journal'

export async function prepareJournal(storage: Pick<Storage, 'getItem'|'removeItem'>, key: string, line: boolean,
  remote: WorkflowRecordBackend | undefined, parse: (raw: string | null) => Checkpoint, encode: (record: Checkpoint) => string) {
  const cache = storage.getItem(key)
  const cloud = remote?.cloudTeamId !== undefined
  const archives = !line ? remote?.archives : undefined
  let row: WorkflowRecordResult | undefined
  let offline = false
  try { row = await remote?.command(0, '', '') }
  catch (err) { if (!cache || !cloud) throw err; offline = true }
  if (row?.locked) return { locked: true as const }
  const state = {
    revision: row?.revision ?? 0, raw: row?.revision ? row.body : cache,
    record: { policy: {} } as Checkpoint, readOnly: false, canRestart: false,
    status: undefined as WorkflowMigrationStatus | undefined, notice: undefined as string | undefined,
    confirmable: false, archives, localHistory: undefined as Checkpoint | undefined, localRaw: undefined as string | undefined,
  }
  const local = !!cache && !state.revision
  function load(raw: string | null, fromCache: boolean) {
    const parsed = parse(raw)
    const migration = raw && remote?.migrate ? remote.migrate(raw, parsed, { line, fromLocalCache: fromCache }) : undefined
    state.record = migration?.record ?? parsed
    state.readOnly = Boolean(migration?.readOnly)
    state.status = migration?.status
    state.notice = migration?.notice
    state.confirmable = Boolean(migration?.confirmable)
    if (archives && !fromCache && ((state.record.run && !state.record.run.runId) || (!state.record.run && (state.record.previous?.length || state.record.job)))) {
      state.readOnly = true
      state.notice ??= '旧版云端运行没有可信回执，只能查看或重新开始。'
    }
    state.canRestart = !!archives && state.readOnly && state.status !== 'read_only_frozen'
  }
  function retained() {
    state.readOnly = true
    state.notice = '历史记录未同步。原始记录仍保存在本机，可重新打开重试。'
    state.canRestart = !!archives && !offline
  }
  try { load(state.raw, local) }
  catch (err) {
    if (!archives) throw err
    retained()
    if (!local && state.revision > 0) {
      // Never quarantine an unknown future schema. Old deployed bodies may
      // predate even the Checkpoint envelope; the restart RPC checks eligibility.
      let legacy = false
      try {
        const doc = JSON.parse(state.raw!)
        legacy = doc && !doc.run?.runId && (doc.schemaVersion === undefined || doc.schemaVersion === 1)
      } catch { /* Undecodable body: retain without suggesting restart. */ }
      state.canRestart = legacy
      state.notice = '云端历史记录无法按当前格式恢复，已保留原始记录。'
    }
  }
  if (archives && cache) {
    try { state.localHistory = parse(cache) } catch { state.localRaw = cache }
  }
  if (offline) { retained(); state.confirmable = false }
  async function upload(explicit = false) {
    if (!remote || !cache || state.revision) return
    const legacy = state.record
    try {
      let active = legacy
      if (cloud && (legacy.run || legacy.previous?.length)) {
        if (!archives) throw Error('[INVALID_ARCHIVE] 缺少历史归档接口')
        await archives.importArchive(legacy)
        const latest = await remote.command(0, '', '')
        if (latest.locked) throw Error('其他窗口正在执行任务')
        state.revision = latest.revision
        if (latest.revision) {
          state.raw = latest.body
          load(latest.body, false)
          return // A competing window owns the active record; keep the local original.
        }
        active = { policy: legacy.policy }
      }
      if (archives && active.job) throw Error('[INVALID_ARCHIVE] 旧任务不能恢复为活动任务')
      const body = encode(active)
      const result = await remote.command(0, body, '')
      if (!Number.isSafeInteger(result.revision) || result.revision <= 0) throw Error('云端未确认保存')
      state.revision = result.revision
      state.raw = body
      load(body, false)
      state.status = 'migrated'
      if (storage.getItem(key) === cache) {
        storage.removeItem(key); state.localHistory = undefined
      }
    } catch (err) {
      const latest = await remote.command(0, '', '').catch(() => undefined)
      if (latest?.revision && !latest.locked) {
        state.revision = latest.revision; state.raw = latest.body; load(latest.body, false)
      } else {
        if (!cloud) throw err
        retained()
        if (/INVALID_(?:DTO|ARCHIVE|TARGET|BODY|CHECK)|FORBIDDEN_|签署快照/.test(String(err))) {
          state.notice = '旧档案不符合当前云端数据契约，保留在本机供查阅；请重新开始编排。'
          state.confirmable = false
        } else if (/权限|TEAM_ACCESS|UNAUTHENTICATED|permission denied/i.test(String(err))) {
          state.notice = '当前账号没有归档权限，历史记录已保留在本机。'
          state.canRestart = false
        }
        if (/已取消|已发布|冻结|VERSION_RELEASED|REQUIREMENT_CANCELED/.test(String(err))) {
          state.canRestart = false; state.status = 'read_only_frozen'; state.confirmable = false
        } else state.confirmable = !!state.canRestart && !/INVALID_|FORBIDDEN_|签署快照/.test(String(err))
        if (explicit) throw err
      }
    }
  }
  if (remote && local && !state.readOnly) await upload()
  return { locked: false as const, state, upload }
}
