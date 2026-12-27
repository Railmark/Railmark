import { useMemo } from 'react'
import { ChevronRight, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { groupRecords, matchesRecord, type StageRecord } from '@/lib/collab/group-records'
import { messageText } from '@/lib/collab/message-text'
import { t } from '@/lib/i18n'
import { actorName, date, time, useSession } from './context'
import styles from './inspector.module.scss'

export function GroupRecords({ search }: { search: string }) {
  const view = useSession()
  const rounds = useMemo(() => groupRecords(view.session), [view.session])
  const matches = rounds.map(round => ({
    ...round,
    records: round.records.filter(record => t('第 {0} 轮', round.number).toLowerCase().includes(search) ||
      t(record.status).toLowerCase().includes(search) || matchesRecord(record, search, id => actorName(view, id))),
  })).filter(round => round.records.length)
  if (!matches.length) return <p className="p-5 text-center text-xs text-muted">{t('未找到匹配的记录')}</p>
  return matches.map((round, index) => <details key={round.number} open={!!search || index === matches.length - 1}>
    <summary className={styles.heading}>
      <ChevronRight size={14} />{t('第 {0} 轮', round.number)}
    </summary>
    <div className={styles.list}>
      {round.records.map(record => <Record key={record.messages[0].id} record={record} />)}
    </div>
  </details>)
}

function Record({ record }: { record: StageRecord }) {
  const view = useSession()
  const { session } = view
  return <div className={styles.event}>
    <strong>{record.stage?.title ?? actorName(view, record.messages[0].actorId)} · {t(record.status)}</strong>
    {record.messages.map(message => {
      const created = new Date(message.createdAt)
      return <div key={message.id}>
        <time>{actorName(view, message.actorId)} · {date(created)} {time(created)}</time>
        <p className="whitespace-pre-wrap">{messageText(message)}</p>
        {message.questions?.map(item => <p key={item.id}>{t('澄清问题')} · {item.id} · {item.question}</p>)}
        {message.answers?.map(item => <p key={item.id}>{t('答复')} · {item.id} · {item.answer}</p>)}
        {!!message.unverifiedItems?.length && <p>{t('未核对项')} · {message.unverifiedItems.join('、')}</p>}
        <Button variant="ghost" size="xs" onClick={() => {
          view.setDrawer(undefined)
          view.select(session.id, undefined, message.id)
        }}>{t('查看原消息')}</Button>
      </div>
    })}
    {record.documents.map(doc => <Button variant="ghost" size="xs" key={doc.id} onClick={() => view.openDoc(doc)}>
      <FileText size={14} />{doc.title} v{doc.version}
    </Button>)}
  </div>
}
