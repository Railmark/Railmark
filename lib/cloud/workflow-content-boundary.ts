import type { Entry } from '../orchestration/run'
import type { ContentOrigin } from '../orchestration/content-origin'
import { REDACTED_MACHINE_OUTPUT, sanitizeHumanText } from './workflow-record-sanitize'

export const confirmedDraftSummary = '已人工确认机器草稿，原文仅在生成设备查看'
export const editedDraftSummary = '已人工编辑机器草稿，混合原文仅在编辑设备查看'
// A cross-repository contract is consumed on the next device, not just
// displayed. Rebuild the restricted field/type format, never upload prose
// from a draft as a contract or substitute a non-parseable status message.
export function confirmedContract(text: string) {
  const fields = new Map<string,string>()
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue
    const item = /^\s*([A-Za-z_][\w.-]{0,63})\s*:\s*(string|number|boolean|integer|int|float|double|object|uuid|date|datetime|null)(\[\])?\s*$/.exec(line)
    if (!item || fields.has(item[1]) || fields.size >= 128 || sanitizeHumanText(line) !== line)
      throw Error('机器生成的共享契约只能同步字段名和基本类型，请人工核对后填写。')
    fields.set(item[1],item[2]+(item[3] ?? ''))
  }
  if (!fields.size) throw Error('请确认跨仓共享字段')
  return [...fields].map(([key,type]) => `${key}:${type}`).join('\n')
}

export function machineText(origin?: ContentOrigin) {
  return origin === 'confirmed_bot' ? confirmedDraftSummary : origin === 'edited_bot' ? editedDraftSummary : REDACTED_MACHINE_OUTPUT
}

// Automatic fields are classified by their producer regardless of text. This
// secondary index catches fragments pasted into otherwise independent fields.
// Index overlapping anchors; short complete lines also match.
export class MachineFragments {
  private anchors = new Set<string>()
  private lines = new Set<string>()
  private saturated = false
  private readonly sources: string[] = []

  add(entry: Entry) {
    if (entry.kind !== 'draft' && entry.kind !== 'proposal') return
    this.remember(entry.text)
    for (const item of entry.output?.items ?? []) this.remember(item.text)
    for (const finding of entry.findings ?? []) this.remember(finding.reason)
  }

  private remember(raw: string) {
    if (!raw || raw === REDACTED_MACHINE_OUTPUT || raw === '复核详情仅保存在执行设备') return
    this.sources.push(raw)
    if (this.saturated) return
    for (const line of raw.split(/\r?\n/)) {
      const text = line.trim()
      if (text.length >= 4 && text.length < 24) this.lines.add(text)
      if (this.lines.size >= 16384) { this.saturated = true; return }
      for (let i = 0; i + 12 <= text.length; i += 4) {
        this.anchors.add(text.slice(i, i + 12))
        if (this.anchors.size + this.lines.size > 16384) { this.saturated = true; return }
      }
    }
  }

  contract = (value: string) => this.human(value) === value ? this.attest(value) : confirmedContract(value)

  attest = (value: string) => {
    const safe = this.human(value)
    if (safe !== value || [REDACTED_MACHINE_OUTPUT,confirmedDraftSummary,editedDraftSummary].some(s => safe.includes(s)) ||
      /<(?:source|redacted-credential|local-path|local-meta)>/.test(safe))
      throw Error('验收证据或契约包含机器原文或敏感内容，请提供独立的人工记录。')
    return safe
  }

  human = (value: string) => {
    if (!value) return ''
    const clean = sanitizeHumanText(value)
    if (!this.anchors.size && !this.lines.size) return clean
    return clean.split(/\r?\n/).map(line => {
      for (let i = 0; i + 12 <= line.length; i++) {
        const part = line.slice(i, i+12)
        if (this.anchors.has(part) || (this.saturated && this.sources.some(s => s.includes(part)))) return REDACTED_MACHINE_OUTPUT
      }
      for (const part of this.lines) if (line.includes(part)) return REDACTED_MACHINE_OUTPUT
      return line
    }).join('\n')
  }
}
