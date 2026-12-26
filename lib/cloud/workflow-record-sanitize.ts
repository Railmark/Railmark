import { verifiedACs } from './workflow-ac'
import type { Change, Verification } from '../mygo-automation'
import type { Checkpoint } from '../orchestration/checkpoint'
import type { ContentOrigin } from '../orchestration/content-origin'
import { CloudSnapshotUnsafeError, type CloudVerificationSummary } from './workflow-record-types'

// A new mount need not live under /home or /Users. Keep repository-relative
// paths, URLs and conventional API routes distinct from absolute file names.
const HOST_PATH_RE = /(?:file:\/\/[^\s"'`<>()]+)|(?:(?<![\w.+/-])\/(?!api\/|v\d+\/)[^/\s"'`<>()]+\/[^\s"'`<>()]+)|(?:(?<![:/])\/\/[\w.$-]+\/[^\s"'`<>()]+)|(?:\b[A-Z]:[\\/][^\s"'`<>()]+)|(?:\\{2,}[\w.$-]+\\+[\w.$-]+(?:\\+[^\s"'`<>()]*)*)/i
const CREDENTIAL_RE = /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|(?:\b(?:sk-|pk_live_|rk_live_|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AKIA|ASIA|AIza|eyJ)[A-Za-z0-9_.-]{10,})|(?:(?:api[_-]?key|secret(?:[_-]?key)?|password|passwd|access[_-]?token|refresh[_-]?token|auth[_-]?token|authorization|lease[_-]?(?:id|token|secret)|private[_-]?key|token|密码|密钥|访问令牌)\\?["']?\s*[:=：]\s*(?:\\?["'][^"'\n]+\\?["']|(?:bearer\s+|basic\s+)?[^\s&,;'"`]+))|(?:\bbearer\s+[A-Za-z0-9._~+/=-]+)|(?:[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@))/i
const DIFF_PATCH_RE = /(?:^|\n)(?:diff --git \S+ \S+|@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@|\+\+\+ [ab]\/|--- [ab]\/|Index: \S+|=== modified file )/m
const STACK_TRACE_RE = /(?:^\s*at\s+(?:async\s+)?[\w$.<>[\] ]+\s*\([^)\n]+:\d+:\d+\)|^\s*at\s+(?:file:\/\/|\/|[A-Za-z]:\\)[^\n]+:\d+:\d+|Traceback \(most recent call last\):|^\s*File "[^"]+", line \d+|^\s*panic:\s+.+|^\s*goroutine \d+ \[[^\]]+\]:|\.(?:ts|tsx|js|mjs|cjs|go|py|rs|java):\d+(?::\d+)?\s*$)/m
const SOURCE_CODE_RE = /(?:```[\s\S]*?```|(?:^|\n)\s*(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const|let|var|import|package|func|def)\s+[A-Za-z_$][\w$]*[\s({:=<]|(?:^|\n)\s*from\s+['"][^'"]+['"]|(?:^|\n)\s*#include\s+<[^>]+>)/m
const LOCAL_META_RE = /(?:(?:spaceKey|gitScope|repoIdentity|deviceConfig|leaseSecret|leaseToken|localPath|worktreePath|directoryId)["']?\s*[:=]\s*[^\s,}]+|railmark\.workflow\.v1:desktop:[^\s"'`]+)/i
const RAW_CLI_NOISE_RE = /(?:\x1b\[[0-9;]*[A-Za-z]|(?:^|\n)\s*(?:TAP version \d+|---\s*\n\s*duration_ms:|not ok \d+ -[\s\S]*\n\s*---|\$ (?:npm|pnpm|yarn|node|go|git|python|pytest|cargo)\b|PASS |FAIL |stdout:|stderr:|exit status \d+|Command failed:))/m

export const REDACTED_MACHINE_OUTPUT = '机器输出含本机路径、源码片段或敏感信息，已省略，请在生成副本的桌面设备查看'
export const REDACTED_ERROR_OUTPUT = '执行错误详情含本机路径或敏感信息，已脱敏，请在执行设备查看完整日志'
export const confirmedDraftSummary = '已人工确认机器草稿，原文仅在生成设备查看'
export const editedDraftSummary = '已人工编辑机器草稿，混合原文仅在编辑设备查看'

export function machineText(origin?: ContentOrigin): string {
  return origin === 'confirmed_bot' ? confirmedDraftSummary : origin === 'edited_bot' ? editedDraftSummary : REDACTED_MACHINE_OUTPUT
}

export function detectMachineLeakReason(text: string): string | undefined {
  if (!text) return undefined
  if (CREDENTIAL_RE.test(text)) return 'credential'
  if (HOST_PATH_RE.test(text) || (text.includes('\\/') && HOST_PATH_RE.test(text.replaceAll('\\/', '/')))) return 'host_path'
  if (DIFF_PATCH_RE.test(text)) return 'diff_or_patch'
  if (STACK_TRACE_RE.test(text)) return 'stack_trace'
  if (SOURCE_CODE_RE.test(text)) return 'source_code'
  if (LOCAL_META_RE.test(text)) return 'local_metadata'
  if (RAW_CLI_NOISE_RE.test(text)) return 'raw_cli_output'
  return undefined
}

export function isSafeRelativePath(path: string): boolean {
  const value = path.trim()
  if (!value || value.length > 512) return false
  if (value.startsWith('/') || value.startsWith('\\') || value.startsWith('~')) return false
  if (value.includes('\\') || value.includes(':') || /[\r\n\t\0]/.test(value)) return false
  if (detectMachineLeakReason(value) || /[\x00-\x1f\x7f]/.test(value)) return false
  return value.split('/').every(part => part.length > 0 && part !== '.' && part !== '..')
}

export function sanitizeCloudChanges(changes: readonly Change[] | undefined): Change[] {
  if (!Array.isArray(changes)) return []
  const clean: Change[] = []
  for (const item of changes) {
    if (!item || typeof item !== 'object') continue
    const path = typeof item.path === 'string' ? item.path.trim() : ''
    const status = typeof item.status === 'string' ? item.status.trim() : ''
    if (!isSafeRelativePath(path) || !/^[A-Z?]{1,4}(?:\d{1,3})?$/.test(status)) continue
    clean.push({ path, status })
  }
  return clean
}

export function sanitizeHumanText(text: string): string {
  if (typeof text !== 'string' || !text) return ''
  let out = text.includes('\\/') && HOST_PATH_RE.test(text.replaceAll('\\/', '/')) ? text.replaceAll('\\/', '/') : text
  out = out.replace(/```[\s\S]*?(?:```|$)/g, '<source>')
  if (DIFF_PATCH_RE.test(out) || STACK_TRACE_RE.test(out)) {
    const kept = out.split(/\r?\n/).filter(line => {
      if (!line.trim()) return true
      if (DIFF_PATCH_RE.test(line) || /^[ +\-\\]/.test(line) || /^@@ -\d+/.test(line)) return false
      if (STACK_TRACE_RE.test(line)) return false
      return !HOST_PATH_RE.test(line) && !CREDENTIAL_RE.test(line) && !LOCAL_META_RE.test(line)
    })
    out = kept.join('\n').trim()
    if (!out || DIFF_PATCH_RE.test(out) || STACK_TRACE_RE.test(out)) return '人工内容含敏感或本机执行片段，已脱敏'
  }
  if (SOURCE_CODE_RE.test(out) || RAW_CLI_NOISE_RE.test(out)) {
    out = out.split(/\r?\n/).filter(line => !SOURCE_CODE_RE.test(line) && !RAW_CLI_NOISE_RE.test(line)).join('\n') || '<source>'
  }
  if (CREDENTIAL_RE.test(out)) out = out.replace(new RegExp(CREDENTIAL_RE.source, 'gi'), '<redacted-credential>')
  if (HOST_PATH_RE.test(out)) out = out.replace(new RegExp(HOST_PATH_RE.source, 'gi'), '<local-path>')
  if (LOCAL_META_RE.test(out)) out = out.replace(new RegExp(LOCAL_META_RE.source, 'gi'), '<local-meta>')
  return out
}

export function sanitizePendingText(text: string): string {
  if (typeof text !== 'string' || !text) return ''
  const reason = detectMachineLeakReason(text)
  if (!reason) return text
  if (reason === 'diff_or_patch' || reason === 'stack_trace' || reason === 'source_code' || reason === 'raw_cli_output') {
    return REDACTED_MACHINE_OUTPUT
  }
  return sanitizeHumanText(text)
}

export function sanitizeSafeToken(value: unknown, maxLen = 128): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > maxLen) return ''
  if (detectMachineLeakReason(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) return ''
  return trimmed
}

// The shared verifier emits fixed classifications (no package names, paths or
// test names); reject a whole report if an unclassified line is appended.
const verifierMessages = {
  'GO_TEST_PASSED · 隔离行为测试通过': true, 'GO_DEPENDENCY · 隔离环境缺少依赖，请在本机核对依赖': true,
  'GO_BUILD_FAILED · 编译失败，请检查本机编译日志': true, 'GO_TEST_FAILED · 行为测试失败，请在本机核对失败断言': true,
  'GO_NOT_VERIFIED · 未取得有效测试结果，请检查工具链并补充实测证据': true,
  'NODE_TEST_FAILED · Node 行为测试失败，请在本机检查断言及运行错误': true,
  'NODE_NO_TEST · 未执行有效测试，请补充实测证据': true, 'NODE_TEST_PASSED · Node 行为测试通过': true,
}

export function sanitizeCloudVerificationReport(
  report: string,
  status: Verification['status'],
): { report: string, structured: CloudVerificationSummary } {
  const normalizedStatus: CloudVerificationSummary['status'] =
    status === 'passed' || status === 'failed' || status === 'manual' ? status : 'manual'
  const raw = typeof report === 'string' ? report.trim() : ''
  const statusLabel = normalizedStatus === 'passed' ? '通过' : normalizedStatus === 'failed' ? '失败' : '需人工核验'

  if (raw.startsWith('隔离 node --test\n')) {
    const cases: Array<{ id?: string, title: string, passed: boolean }> = []
    let passedCount = 0
    let failedCount = 0
    let redacted = false
    const safeLines = ['隔离 node --test']
    let seq = 0
    for (const line of raw.split(/\r?\n/).slice(1)) {
      const summaryPass = /^# pass (\d+)\s*$/.exec(line)
      if (summaryPass) { passedCount += Number(summaryPass[1]); continue }
      const summaryFail = /^# fail (\d+)\s*$/.exec(line)
      if (summaryFail) { failedCount += Number(summaryFail[1]); continue }
      const match = /^(?:([^·\n]+ · ))?(ok|not ok) (\d+) - (.+)$/.exec(line)
      if (!match) {
        if (line.trim() && !/^(?:TAP version \d+|1\.\.\d+|# (?:tests|suites|cancelled|skipped|todo|duration_ms)\b)/.test(line.trim())) {
          redacted = true
        }
        continue
      }
      seq += 1
      if (match[1]) redacted = true
      const passed = match[2] === 'ok' && !/\s+#\s+(?:SKIP|TODO)\b/i.test(match[4])
      const rawTitle = match[4].trim()
      const id = /^((?:\d+-)?AC\d+(?:V[1-9]\d{0,5})?)\b/.exec(rawTitle)?.[1]
      const title = id ?? `用例 ${seq}`
      if (title !== rawTitle) redacted = true
      cases.push({ ...(id ? { id } : {}), title, passed })
      safeLines.push(`${passed ? 'ok' : 'not ok'} ${seq} - ${title}`)
    }
    if (cases.length > 0) {
      const effectivePassed = passedCount || cases.filter(c => c.passed).length
      const effectiveFailed = failedCount || cases.filter(c => !c.passed).length
      if (effectivePassed > 0) safeLines.push(`# pass ${effectivePassed}`)
      if (effectiveFailed > 0) safeLines.push(`# fail ${effectiveFailed}`)
      return {
        report: safeLines.join('\n'),
        structured: {
          status: normalizedStatus,
          passedCount: effectivePassed,
          failedCount: effectiveFailed,
          cases,
          redacted,
          ...(redacted ? { reason: 'structured_tap_only' } : {}),
        },
      }
    }
  }

  const reason = detectMachineLeakReason(raw)
  const classifications = raw.replace(/^隔离 (?:node --test|go test -count=1)\n/, '').split('\n')
  if (!raw || (classifications.length <= 8 && classifications.every(line => Object.hasOwn(verifierMessages, line.replace(/^包 [1-8] · /, '')) ||
      (status === 'passed' && verifiedACs(line))))) {
    return { report: raw, structured: { status: normalizedStatus, redacted: false } }
  }
  return {
    report: `独立验证结果：${statusLabel}（原始测试日志已脱敏，请在生成副本的桌面设备查看）`,
    structured: { status: normalizedStatus, redacted: true, reason: reason ?? 'raw_log_omitted' },
  }
}

export function assertSafeSignedSnapshot(snapshot: string): string {
  if (typeof snapshot !== 'string' || !snapshot.trim()) {
    throw new CloudSnapshotUnsafeError('签署快照缺失或格式无效，拒绝上云')
  }
  let parsed: unknown
  try { parsed = JSON.parse(snapshot) }
  catch { throw new CloudSnapshotUnsafeError('签署快照不是有效 JSON，拒绝上云') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CloudSnapshotUnsafeError('签署快照结构无效，拒绝上云')
  }
  const doc = parsed as Record<string, unknown>
  if (typeof doc.acceptance !== 'string' || !Array.isArray(doc.children)) {
    throw new CloudSnapshotUnsafeError('签署快照缺少验收条款，拒绝上云')
  }
  const fields: string[] = []
  const sourceKeys = ['title', 'implementation', 'scope', 'acceptance']
  const invalid = () => { throw new CloudSnapshotUnsafeError('签署快照含不受支持的字段，拒绝改写并阻止上云') }
  if (Object.keys(doc).some(k => k !== 'children' && (!sourceKeys.includes(k) || typeof doc[k] !== 'string'))) invalid()
  for (const key of ['title', 'implementation', 'scope', 'acceptance']) {
    if (typeof doc[key] === 'string') fields.push(doc[key])
  }
  for (const child of doc.children) {
    if (!child || typeof child !== 'object' || Array.isArray(child)) invalid()
    const c = child as Record<string, unknown>
    if (!Number.isSafeInteger(c.id) || Number(c.id) <= 0 || typeof c.acceptance !== 'string' ||
      Object.keys(c).some(k => k !== 'id' && (!sourceKeys.includes(k) || typeof c[k] !== 'string'))) invalid()
    for (const key of ['title', 'implementation', 'scope', 'acceptance']) {
      if (typeof c[key] === 'string') fields.push(c[key])
    }
  }
  for (const value of fields) {
    if (detectMachineLeakReason(value)) {
      throw new CloudSnapshotUnsafeError('签署快照含敏感凭据、本机路径或源码 Diff，拒绝静默改写并阻止上云')
    }
  }
  return snapshot
}

export function detectSensitivePersonalCacheFields(record: Checkpoint): string[] {
  const hits = new Set<string>()
  const inspect = (field: string, value: string | undefined) => {
    if (value && detectMachineLeakReason(value)) hits.add(field)
  }
  inspect('job.reason', record.job?.reason)
  inspect('pending.text', record.pending?.text)
  for (const [k, v] of Object.entries(record.pending?.evidence ?? {})) inspect(`pending.evidence.${k}`, v)
  for (const [k, v] of Object.entries(record.pending?.resolutions ?? {})) inspect(`pending.resolutions.${k}`, v)
  for (const [k, v] of Object.entries(record.pending?.contracts ?? {})) inspect(`pending.contracts.${k}`, v)

  const runs = [...(record.previous ?? []), ...(record.run ? [record.run] : [])]
  for (const [ri, run] of runs.entries()) {
    const prefix = ri < (record.previous?.length ?? 0) ? `previous[${ri}]` : 'run'
    try { assertSafeSignedSnapshot(run.snapshot) } catch { hits.add(`${prefix}.snapshot`) }
    for (const [li, entry] of run.log.entries()) {
      const ep = `${prefix}.log[${li}]`
      inspect(`${ep}.text`, entry.text)
      if (entry.product?.result.directory?.trim()) hits.add(`${ep}.product.result.directory`)
      if (entry.check?.diff?.trim()) hits.add(`${ep}.check.diff`)
      if (entry.product?.check?.diff?.trim()) hits.add(`${ep}.product.check.diff`)
      inspect(`${ep}.product.result.summary`, entry.product?.result.summary)
      inspect(`${ep}.check.report`, entry.check?.report)
      inspect(`${ep}.product.check.report`, entry.product?.check?.report)
      for (const f of entry.findings ?? []) inspect(`${ep}.findings.${f.id}`, f.reason)
      for (const item of entry.output?.items ?? []) inspect(`${ep}.output.items.${item.id}`, item.text)
      for (const [k, v] of Object.entries(entry.evidence ?? {})) inspect(`${ep}.evidence.${k}`, v)
      for (const [k, v] of Object.entries(entry.resolutions ?? {})) inspect(`${ep}.resolutions.${k}`, v)
      for (const [k, v] of Object.entries(entry.contracts ?? {})) inspect(`${ep}.contracts.${k}`, v)
    }
  }
  return [...hits]
}
