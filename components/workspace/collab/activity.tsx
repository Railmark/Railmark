import { useMemo } from 'react'
import { Activity, ChevronRight, FileCode, MessageSquareText } from 'lucide-react'
import type { ActivityEvent, CollabMessage } from '@/lib/collab/types'
import { isConsultationCancellation } from '@/lib/collab/consultation'
import { t } from '@/lib/i18n'
import { time, useSession } from './context'
import styles from './inspector.module.scss'

interface Step {
  id: string
  kind: string
  type: string
  actorId?: string
  label: string
  text: string
  diff: string
  exitCode?: number
  timestamp: string
}

interface Payload {
  toolName?: string
  toolCallId?: string
  turnId?: string
  messageId?: string
  stage?: string
  summary?: string
  reason?: string
  text?: string
  delta?: string
  diffPreview?: string
  exitCode?: number
}

export function groupActivity(events: ActivityEvent[]) {
  const runs = new Map<string, Map<string, Step>>()
  for (const event of events) {
    if (event.type.startsWith('pi.control.') || event.type === 'model.usage' || event.type === 'model.invoked') continue
    const data = (event.payload ?? {}) as Payload
    const kind = event.type.split('.')[0]
    const id = kind + ':' + (kind === 'run' ? event.seq :
      data.toolCallId ?? data.turnId ?? data.messageId ?? (event.type.endsWith('.delta') ? 'stream' : event.seq))
    const steps = runs.get(event.runId) ?? new Map<string, Step>()
    runs.set(event.runId, steps)
    const step = steps.get(id) ?? {
      id, kind, type: event.type, actorId: event.actorId, timestamp: event.timestamp,
      label: data.toolName ?? data.stage ?? event.type, text: '', diff: '',
    }
    steps.set(id, step)
    if (data.summary || data.reason || data.text) step.text += (step.text ? '\n' : '') + (data.summary || data.reason || data.text)
    if (data.delta) step.text += data.delta
    if (data.diffPreview) step.diff = data.diffPreview
    if (data.exitCode !== undefined) step.exitCode = data.exitCode
  }
  return Array.from(runs, ([id, steps]) => ({ id, steps: Array.from(steps.values()) }))
}

function runStatus(step: Step, outcome?: CollabMessage) {
  if (step.type === 'run.started') return t('已启动')
  if (step.type === 'run.completed') return t('执行完成')
  if (step.type === 'run.failed') return t('执行失败')
  if (step.type === 'run.canceled') {
    return outcome && (!step.actorId || step.actorId === String(outcome.actorId)) && isConsultationCancellation(outcome)
      ? t('已取消咨询') : t('已取消')
  }
}

function ActivityStep({ step, outcome }: { step: Step, outcome?: CollabMessage }) {
  const Icon = step.kind === 'tool' ? FileCode : step.kind === 'stream' ? MessageSquareText : Activity
  const status = runStatus(step, outcome)
  const label = step.kind === 'thinking' ? t('思考过程') : step.kind === 'stream' ? t('回复内容')
    : status && step.label === step.type ? undefined : step.label
  const text = step.text.trim()
  const hasText = !!text && !(step.type === 'run.canceled' &&
    [t('已取消'), t('已取消咨询'), '已取消协作执行', 'context canceled'].includes(text))
  const hasDiff = !!step.diff.trim()
  const heading = <>
    <Icon size={14} className="shrink-0" />
    {label && <span className="min-w-0 wrap-anywhere">{label}</span>}
    {status && <span className="ms-auto shrink-0 text-xs font-normal text-muted">{status}</span>}
    {step.exitCode !== undefined && <span className="ms-auto shrink-0 font-mono">{t('退出码 {0}', step.exitCode)}</span>}
  </>
  if (!hasText && !hasDiff) {
    return <div className={styles.event + ' flex items-center gap-2 font-medium'}>{heading}</div>
  }
  return <details className={styles.event}>
    <summary className={styles.heading}>{heading}<ChevronRight size={14} /></summary>
    {hasText && <pre>{step.text}</pre>}
    {hasDiff && <pre>{step.diff}</pre>}
  </details>
}

export function WorkActivity() {
  const { session, events } = useSession()
  const runs = useMemo(() => groupActivity(events), [events])
  if (!runs.length) return <div className={styles.list}>
    <p className="text-xs leading-relaxed text-muted">{t('细粒度执行过程仅保留在执行者本机，当前展示已同步的里程碑与交付产物')}</p>
    {session.messages.filter(item => item.type !== 'human').map(message =>
      <div className={styles.event} key={message.id}>
        <time>{time(new Date(message.createdAt))}</time>
        <p>{isConsultationCancellation(message) ? t('已取消咨询') : message.text}</p>
      </div>)}
    {session.docs.map(doc => <div className={styles.event} key={doc.id}>{doc.title} v{doc.version}</div>)}
  </div>
  // Only the current run has a durable link to the session's latest outcome.
  const outcome = session.messages.findLast(m => m.type === 'plan' || m.type === 'failed' || m.type === 'summary')
  return <div className={styles.list}>
    {runs.map((run, index) => <details key={run.id} open={index === runs.length - 1}>
      <summary className={styles.heading}>
        <ChevronRight size={14} />{t('第 {0} 轮', index + 1)}
        <time>{time(new Date(run.steps[0].timestamp))}</time>
      </summary>
      <div className={styles.list}>
        {run.steps.map(step => <ActivityStep key={step.id} step={step}
          outcome={run.id === session.runId ? outcome : undefined} />)}
      </div>
    </details>)}
  </div>
}
