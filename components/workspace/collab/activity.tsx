import { useMemo } from 'react'
import { Activity, ChevronRight, FileCode, MessageSquareText } from 'lucide-react'
import type { ActivityEvent } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { time, useSession } from './context'
import styles from './inspector.module.scss'

interface Step {
  id: string
  kind: string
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
    if (event.type.startsWith('pi.control.')) continue
    const data = (event.payload ?? {}) as Payload
    const kind = event.type.split('.')[0]
    const id = kind + ':' + (data.toolCallId ?? data.turnId ?? data.messageId ?? (event.type.endsWith('.delta') ? 'stream' : event.seq))
    const steps = runs.get(event.runId) ?? new Map<string, Step>()
    runs.set(event.runId, steps)
    const step = steps.get(id) ?? {
      id, kind, timestamp: event.timestamp, label: data.toolName ?? data.stage ?? event.type, text: '', diff: '',
    }
    steps.set(id, step)
    if (data.summary || data.reason || data.text) step.text += (step.text ? '\n' : '') + (data.summary || data.reason || data.text)
    if (data.delta) step.text += data.delta
    if (data.diffPreview) step.diff = data.diffPreview
    if (data.exitCode !== undefined) step.exitCode = data.exitCode
  }
  return Array.from(runs, ([id, steps]) => ({ id, steps: Array.from(steps.values()) }))
}

export function WorkActivity() {
  const { session, events } = useSession()
  const runs = useMemo(() => groupActivity(events), [events])
  if (!runs.length) return <div className={styles.list}>
    <p className="text-xs leading-relaxed text-muted">{t('细粒度执行过程仅保留在执行者本机，当前展示已同步的里程碑与交付产物')}</p>
    {session.messages.filter(item => item.type !== 'human').map(message =>
      <div className={styles.event} key={message.id}>
        <time>{time(new Date(message.createdAt))}</time>
        <p>{message.text}</p>
      </div>)}
    {session.docs.map(doc => <div className={styles.event} key={doc.id}>{doc.title} v{doc.version}</div>)}
  </div>
  return <div className={styles.list}>
    {runs.map((run, index) => <details key={run.id} open={index === runs.length - 1}>
      <summary className={styles.heading}>
        <ChevronRight size={14} />{t('第 {0} 轮', index + 1)}
        <time>{time(new Date(run.steps[0].timestamp))}</time>
      </summary>
      <div className={styles.list}>
        {run.steps.map(step => {
          const Icon = step.kind === 'tool' ? FileCode : step.kind === 'stream' ? MessageSquareText : Activity
          return <details key={step.id} className={styles.event}>
            <summary className={styles.heading}>
              <Icon size={14} />
              <span className="truncate">{step.kind === 'thinking' ? t('思考过程') : step.kind === 'stream' ? t('回复内容') : step.label}</span>
              {step.exitCode !== undefined && <span className="ml-auto font-mono">{t('退出码 {0}', step.exitCode)}</span>}
              <ChevronRight size={14} />
            </summary>
            {step.text && <pre>{step.text}</pre>}
            {step.diff && <pre>{step.diff}</pre>}
          </details>
        })}
      </div>
    </details>)}
  </div>
}
