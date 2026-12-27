import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useCollab } from '@/lib/collab/store'
import { aggregateUsage, counters, usageEntries, usageRange } from '@/lib/collab/usage'
import { useUsageHistory } from '@/lib/collab/usage-sync'
import { t } from '@/lib/i18n'
import { OptionSelect } from '@/components/ui/option-select'
import { actorName, useSession } from './context'
import styles from './inspector.module.scss'

const labels = { input: '输入', output: '输出', cached: '缓存读取', total: '总量' } as const

export function ModelUsage() {
  const view = useSession()
  const timelines = useCollab(s => s.events)
  const [open, setOpen] = useState(false)
  const [group, change] = useState<'session' | 'actor' | 'stage' | 'model'>('model')
  const sessions = group === 'session' ? view.sessions : [view.session]
  const { records, loading, failed } = useUsageHistory(sessions, timelines, open)
  const rows = useMemo(() => {
    const entries = usageEntries(records)
    return aggregateUsage(entries, group)
  }, [group, records])
  const range = usageRange(records)
  const name = (key: string) => {
    if (!key) return t('未报告')
    if (group === 'session') return view.sessions.find(s => s.id === key)?.name ?? key
    if (group === 'stage') {
      const stage = view.session.stages.find(s => s.id === key)
      return stage ? stage.title + ' · ' + key : key
    }
    return group === 'actor' ? actorName(view, Number(key)) : key
  }
  return <details className={styles.usage} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className={styles.heading}>
      {t('模型用量')}<span>{t('本机')}</span><ChevronRight size={14} aria-hidden />
    </summary>
    <div className="grid min-w-0 grid-cols-1 gap-2 text-xs leading-relaxed">
      <p className="text-muted">{t('仅统计本机保留的执行事件。缓存读取可能已包含在输入中。')}</p>
      <OptionSelect aria-label={t('模型用量')} id="collab-usage-group" value={group} onChange={value => change(value as typeof group)}
        options={[{ value: 'model', label: t('按模型') }, { value: 'actor', label: t('按成员') },
          { value: 'stage', label: t('按节点') }, { value: 'session', label: t('按会话') }]} />
      <p className="text-muted">{group === 'session' ? t('当前团队可见会话 · {0} 个', sessions.length) : t('当前会话')}
        {range && <span className="block">{new Date(range.from).toLocaleString()} – {new Date(range.to).toLocaleString()}</span>}
      </p>
      {loading && <p role="status">{t('正在读取本机用量')}</p>}
      {!!failed && <p role="alert" className="text-danger">{t('有 {0} 个会话的用量暂不可用', failed)}</p>}
      {!loading && !rows.length && <p className="text-muted">{t('未报告')}</p>}
      {rows.map(row => <section className="grid min-w-0 gap-1" key={row.key}>
        <strong className="wrap-anywhere">{name(row.key)}</strong>
        <dl className={styles.meta}>
          {counters.map(field => <div className="contents" key={field}>
            <dt>{t(labels[field])}</dt>
            <dd>{row.sums[field] === undefined ? t('未报告') : row.sums[field]!.toLocaleString() +
              (row.incomplete.has(field) ? ' · ' + t('部分未报告') : '')}</dd>
          </div>)}
        </dl>
      </section>)}
    </div>
  </details>
}
