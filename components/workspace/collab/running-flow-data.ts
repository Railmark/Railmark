import { messageText } from '@/lib/collab/message-text'
import { progress as questionProgress } from '@/lib/collab/questions'
import { sessionProgress } from '@/lib/collab/session-progress'
import type { CollabSession } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { statusLabel } from './context'

export function runningFlowData(session: CollabSession, myActorId: number) {
  const progress = sessionProgress(session, myActorId)
  const { current, ownerActorId, pending, next } = progress
  const card = session.messages.find(message => message.id === pending?.anchor)
  const questions = card?.questions && !pending?.gate?.approval && card.stageIndex === current?.index
    ? questionProgress(session, card).visible : []
  const question = questions.map(row => row.question).join(' · ')
  const labels = {
    completed: t('已完成'),
    running: t('进行中'),
    blocked: question ? (pending?.mine ? t('等你回答') : t('等待回答')) : statusLabel(session, myActorId),
    failed: t('执行失败'),
    pending: t('未开始'),
    parallel: t('并行待处理'),
    returned: t('已退回'),
    unknown: t('状态未知'),
  }
  const nodes = progress.nodes.map(node => {
    const active = node === current
    const actorId = active ? ownerActorId : node.stage.actorId
    const source = session.messages.find(message => message.id === node.anchor)
    const doc = session.docs.find(item => item.id === node.output?.docId)
    const summary = doc ? doc.title + ' · v' + doc.version : source && messageText(source)
    const detail = active ? question || pending?.reason || summary : summary
    return { ...node, actorId, label: labels[node.status], detail, question: active && !!question }
  })
  const focus = current?.index ?? nodes.findLast(node => node.status === 'completed')?.index
  return {
    nodes, focus, ownerActorId, current: current && nodes[current.index],
    next: next.map(node => node.stage.title).join('、'),
    revision: progress.returns.at(-1),
  }
}

export type RunningFlowData = ReturnType<typeof runningFlowData>
