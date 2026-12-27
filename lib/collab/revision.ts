import type { Requirement } from '../mygo'
import { cell, latest, sourceChanged, type Outcome } from './documents'
import { assertRevisionAllowed } from './flow-inputs'
import { message, returnToReview } from './relay'
import type { CollabDoc, CollabSession } from './types'

function locate(lines: string[], anchor: string) {
  if (/^[1-9]\d*$/.test(anchor)) {
    const index = Number(anchor) - 1
    const line = lines[index]
    if (!line?.trim() || /^\s*(?:#|[|]|`{3}|~~~|[-*_]{3,})/.test(line)) throw Error('批注位置无效')
    return index
  }
  if (!/^(?:R|AC|D)[1-9]\d*$/.test(anchor)) throw Error('批注位置无效')
  const matches = lines.flatMap((line, index) => {
    const label = line.match(/^\s*(?:\||[-*+])?\s*((?:R|AC|D)\d+)\b/)?.[1]
    return label === anchor ? [index] : []
  })
  if (matches.length !== 1) throw Error('批注位置缺失或重复')
  return matches[0]
}

function replaceParagraph(lines: string[], index: number, text: string) {
  const line = lines[index]
  const prefix = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:D\d+\s+)?/)?.[0] ?? ''
  let end = index + 1
  while (end < lines.length && lines[end].trim() && !/^\s*(?:[#|>]|[-*+]\s|\d+[.)]\s|~~~|`{3})/.test(lines[end])) end++
  lines.splice(index, end - index, prefix + text)
}

function reviseBaseline(doc: CollabDoc, lines: string[], index: number, anchor: string, text: string) {
  const number = Number(anchor.slice(1))
  const records = doc.baseline
  const previous = records?.[number - 1]
  if (!records || !previous || previous.revisedBy) throw Error('请在当前有效的需求条目上修订')
  if (previous.text === text) throw Error('修订内容未变化')
  const next = 'R' + (records.length + 1)
  const origin = '修正 ' + anchor
  const last = lines.findIndex(line => line.startsWith('| R' + records.length + ' |'))
  if (last < index || !lines[index].endsWith('| 有效 |')) throw Error('基线记录与文档内容不一致')
  lines[index] = lines[index].replace(/\| 有效 \|$/, '| 已被 ' + next + ' 修正 |')
  lines.splice(last + 1, 0, '| ' + [next, cell(text), origin, '有效'].join(' | ') + ' |')
  return [...records.map((row, i) => i === number - 1 ? { ...row, revisedBy: next } : row),
    { text, origin, revisedBy: '' }]
}

function reviseAcceptance(doc: CollabDoc, lines: string[], index: number, anchor: string, text: string) {
  const cells = lines[index].split('|')
  if (doc.kind === 'report' && cells.length === 5) {
    cells[3] = ' 未实测 '
    lines[index] = cells.join('|')
    return doc.acceptance
  }
  const number = Number(anchor.slice(2))
  if (doc.kind !== 'requirement' || cells.length !== 4 || !doc.acceptance?.[number - 1]) {
    throw Error('验收条目与文档内容不一致')
  }
  cells[2] = ' ' + cell(text) + ' '
  lines[index] = cells.join('|')
  return doc.acceptance.map((item, i) => i === number - 1 ? text : item)
}

export function revise(s: CollabSession, req: Requirement, actorId: number, docId: string, anchor: string, out: Outcome,
  editor = s.gate?.ownerActorId): CollabSession {
  if (s.status === 'completed' || s.requirementId !== req.id) throw Error('当前会话不可修订')
  const doc = s.docs.find(item => item.id === docId)
  if (!doc || latest(s, doc.kind)?.id !== docId) throw Error('文档已更新，请对照新版后再提交批注')
  assertRevisionAllowed(s, doc.id)
  if (doc.kind === 'requirement' && sourceChanged(s, req) && doc.sourceAcceptanceHash)
    throw Error('原验收标准已变化，请先重新澄清需求再修订')
  const text = out.replacement?.trim()
  if (!text || /[\r\n]/.test(text) || /^(?:#{1,6}\s|[|]|[-*+]\s|\d+[.)]\s|~~~|`{3})/.test(text)) {
    throw Error('请提供单段替换正文')
  }
  const lines = doc.markdown.split('\n')
  const index = locate(lines, anchor)
  const revised: CollabDoc = {
    ...doc, id: crypto.randomUUID(), version: doc.version + 1, actorId, summary: out.summary,
    createdAt: new Date().toISOString(),
  }
  const unchecked = [...out.unverifiedItems]
  if (anchor.startsWith('R')) {
    revised.baseline = reviseBaseline(doc, lines, index, anchor, text)
  } else if (anchor.startsWith('AC')) {
    const acceptance = reviseAcceptance(doc, lines, index, anchor, text)
    if (acceptance) revised.acceptance = acceptance
    if (doc.kind === 'report') {
      revised.retestRequired = true
      const notice = anchor + ' 未实测'
      unchecked.push(notice)
      const start = lines.indexOf('## 未核对项')
      if (start < 0) throw Error('验收报告缺少未核对项，请重新测试')
      const items = lines.slice(start + 1).filter(line => line.trim() && line !== '本轮无跳过项')
      const pending = [...new Set([...items, notice])]
      lines.splice(start + 1, lines.length, '', ...pending)
      revised.summary = anchor + ' 待重新实测'
    }
  } else if (anchor.startsWith('D')) {
    if (doc.kind !== 'report') throw Error('缺陷条目与文档内容不一致')
    lines[index] = '- ' + anchor + ' ' + text
  } else {
    if (doc.kind === 'report' && lines.slice(0, index).some(line => line === '## 实机截图与命令证据索引' || line === '## 未核对项'))
      throw Error('实测证据与未核对项由测试结果生成，请重新测试')
    replaceParagraph(lines, index, text)
  }
  revised.markdown = lines.join('\n')
  if (revised.markdown === doc.markdown) throw Error('修订内容未变化')
  const summary = [revised.summary, ...(out.evidence ?? []).slice(0, 3)].join('\n')
  const next = message({ ...s, docs: [...s.docs, revised] }, actorId, 'summary', summary,
    { commentIndex: s.messages.at(-1)?.commentIndex, stageIndex: s.messages.at(-1)?.stageIndex ?? s.stageIndex, docId: revised.id, unverifiedItems: [...new Set(unchecked)] })
  const red = s.stages.findIndex(st => st.slot === 'spec_reviewer')
  if (doc.kind !== 'requirement' || red < 0 || s.stageIndex < red) return next
  if (!editor || (s.gate && editor !== s.gate.ownerActorId)) throw Error('请由当前责任人发起修订')
  return returnToReview(next, editor, red)
}
