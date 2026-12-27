import type { RoomMessage } from './room-model'
import type { Requirement } from '../mygo'
import type { CollabDoc, CollabSession, CollabMessage } from './types'
import { activeDocument, activeSummary, documentOrigin } from './flow-inputs'
import { acceptanceTags, latest, reportInputsChanged, sourceChanged } from './documents'
import { decisionsIn } from './decision-history'
import { referencedDoc, versionedReferences } from './references'

type Source = { text: string, id?: string, question?: string, actorId?: number, cardId?: string, questionId?: string }

function sources(s: CollabSession, req?: Requirement): Source[] {
  const rows: Source[] = []
  if (req?.title) rows.push({ text: req.title })
  for (const item of decisionsIn(s)) {
    rows.push({ text: item.answer, question: item.question.question, actorId: item.reply.actorId,
      id: item.reply.id, cardId: item.card.id, questionId: item.question.id })
  }
  for (const m of s.messages) {
    if (m.type !== 'human' || m.answerTo || m.reviewAction || m.consultationId || m.advice || m.approvedNodeId ||
      m.contractApproval || m.transferTo || (m.intervention && m.intervention.kind !== 'adopt' &&
      !(m.intervention.kind === 'confirm' && m.intervention.accepted))) continue
    rows.push({ text: m.text, id: m.intervention?.kind === 'adopt' ? m.intervention.roomId : m.id,
      actorId: m.intervention?.kind === 'adopt' ? m.intervention.authorId : m.actorId })
  }
  return rows
}

function matchingRows(texts: string[], quote?: string) {
  if (!quote?.trim()) return []
  return texts.flatMap((text, index) => text.includes(quote) ? [index] : [])
}

function clauses(s: CollabSession, source: Source, doc?: CollabDoc) {
  if (!doc || activeDocument(s, 'requirement') !== doc) return { baseline: [], acceptance: [] }
  const origin = documentOrigin(s, doc.id)
  const decision = origin?.nodeOutput?.decisions.find(d => d.cardId === source.cardId && d.questionId === source.questionId)
  const reply = source.id && s.messages.find(m => m.id === source.id)
  const currentAnswer = !source.cardId || (!!reply && origin && s.messages.indexOf(reply) < s.messages.indexOf(origin))
  const links = source.id && s.messages.some(m => m.intervention?.kind === 'adopt' && m.intervention.roomId === source.id)
    ? [...source.text.matchAll(/@((?:R|AC)\d+@v\d+)(?![\w/-])/g)]
      .map(m => referencedDoc(s, m[1])).filter(item => item?.doc.id === doc.id) : []
  const baseline = doc.baseline ?? []
  const acceptance = doc.acceptance ?? []
  const rows = currentAnswer && decision ? matchingRows(baseline.map(row => row.text), decision.clause)
    : baseline.flatMap((row, i) => row.text === source.text ? [i] : [])
  const criteria = currentAnswer && decision ? matchingRows(acceptance, decision.acceptance)
    : acceptance.flatMap((text, i) => text === source.text ? [i] : [])
  for (const item of links) {
    if (item?.anchor?.startsWith('R')) rows.push(Number(item.anchor.slice(1)) - 1)
    if (item?.anchor?.startsWith('AC')) criteria.push(Number(item.anchor.slice(2)) - 1)
  }
  return {
    baseline: [...new Set(rows)].filter(i => baseline[i] && !baseline[i].revisedBy).map(i => ({
      anchor: 'R' + (i + 1), text: baseline[i].text })),
    acceptance: [...new Set(criteria)].filter(i => acceptance[i]).map(i => ({
      anchor: 'AC' + (i + 1), text: acceptance[i], index: i })),
  }
}

function validReports(s: CollabSession, req?: Requirement) {
  const report = latest(s, 'report')
  return !!req && !!report && !report.retestRequired && !reportInputsChanged(s, req)
}

function taskTrace(s: CollabSession, tag: string, report: CollabDoc | undefined, valid: boolean) {
  const coder = activeSummary(s, s.stages.findIndex(st => st.slot === 'coder'))
  const tester = activeSummary(s, s.stages.findIndex(st => st.slot === 'tester'))
  const tests = valid && tester?.docId === report?.id ? tester?.delivery?.checks : undefined
  const plans = s.stages.flatMap((stage, index) => {
    if (!['architect', 'coder', 'custom'].includes(stage.slot)) return []
    const message = activeSummary(s, index)
    if (!message?.delivery?.tasks?.length) return []
    return [{ message, tasks: message.delivery.tasks }]
  })
  return plans.flatMap(({ message, tasks }) => tasks.filter(task => task.tags.includes(tag)).map(task => ({
    task, messageId: message.id, targets: task.targets.map(target => {
      const copy = coder?.delivery?.checks.find(check => check.target === target)
      const check = copy && tests?.find(row => row.target === target && row.artifact === copy.artifact &&
        row.digest === copy.digest && row.revision === copy.revision && row.base === copy.base &&
        row.diffDigest === copy.diffDigest && row.status === 'passed')
      const evidence = check?.runs?.filter(run => run.status === 'passed' && run.exitCode === 0 &&
        run.passed?.includes(tag) && !run.failed?.includes(tag)) ?? []
      return { target, copy, coderId: coder?.id, testerId: evidence.length ? tester?.id : undefined, evidence }
    }),
  })))
}

export function traceReferences(s: CollabSession, discussion: RoomMessage[]) {
  const refs = versionedReferences(s)
  const messages = [...s.messages, ...discussion].filter(m => 'type' in m ? m.type === 'human' : m.kind === 'message')
  return messages.flatMap(source => {
    const links = refs.filter(ref => {
      const pos = source.text.indexOf('@' + ref.token)
      return pos >= 0 && !/[\w/-]/.test(source.text[pos + ref.token.length + 1] ?? '')
    })
    return links.length ? [{ source, links }] : []
  })
}

export function traceRecords(s: CollabSession, req?: Requirement) {
  const doc = latest(s, 'requirement')
  const report = latest(s, 'report')
  const stale = !!doc && (activeDocument(s, 'requirement') !== doc || sourceChanged(s, req))
  const valid = !stale && validReports(s, req)
  const tags = req ? acceptanceTags(s, req) : []
  const sourcesInSession = sources(s, req)
  return sourcesInSession.map(source => {
    const rows = clauses(s, source, stale ? undefined : doc)
    const acceptance = rows.acceptance.map(ac => {
      const tag = tags[ac.index]
      const tasks = tag ? taskTrace(s, tag, report, valid) : []
      const result = report?.markdown.split('\n').find(line => line.startsWith('| ' + ac.anchor + ' |'))
      const verified = !!result?.endsWith(' | 通过 · ' + tag + ' |') && tasks.length > 0 && tasks.every(row =>
        row.targets.length > 0 && row.targets.every(t => t.evidence.length > 0))
      return { ...ac, tag, tasks, report, stale: !!report && !valid, verified }
    })
    return { source, doc, stale, baseline: rows.baseline, acceptance }
  })
}
