import { useState, type ReactNode } from 'react'
import type { ArchiveSummary } from '@/lib/cloud/workflow-history-client'
import { t } from '@/lib/i18n'
import type { Journal } from '@/lib/orchestration/journal'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'
import { Button } from '@/components/ui/button'
import { WorkflowDetails, WorkflowRaw, WorkflowText } from './workflow-parts'

export function WorkflowArchives({ journal, render }: { journal: Journal, render: (record: Checkpoint) => ReactNode }) {
  const [rows, setRows] = useState<ArchiveSummary[]>()
  const [more, setMore] = useState(false)
  const [detail, setDetail] = useState<{ id: number, record: Checkpoint }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function open(id?: number) {
    const history = journal.archives
    if (!history || busy) return
    setBusy(true); setError('')
    try {
      if (id !== undefined) setDetail({ id, record: await history.read(id) })
      else {
        const page = await history.list(rows?.at(-1)?.archiveId)
        setRows([...(rows ?? []), ...page]); setMore(page.length === 50)
      }
    } catch (e) { setError(e instanceof Error ? e.message : t('云端历史档案无效')) }
    finally { setBusy(false) }
  }
  function body(record: Checkpoint) {
    return <>{render(record)}{record.pending?.text && <WorkflowText text={record.pending.text} />}
      {record.job && <WorkflowText text={`${record.job.label} · ${record.job.status}`} />}</>
  }
  return <WorkflowDetails title={t('只读历史档案')}>
    <p>{t('历史档案不提供交付、测试或验收凭据。')}</p>
    {journal.localHistory && <WorkflowDetails title={t('本机保留的历史记录')}>{body(journal.localHistory)}</WorkflowDetails>}
    {journal.localRaw && <WorkflowDetails title={t('本机保留的历史记录')}><WorkflowRaw text={journal.localRaw} label={t('复制原始记录')} /></WorkflowDetails>}
    {journal.archives && <>{(!rows || more) && <Button disabled={busy} type="button" size="xs" onClick={() => void open()}>{t('查看云端历史档案')}</Button>}
      {rows?.length === 0 && <p>{t('暂无云端历史档案')}</p>}
      {rows?.map(row => <div key={row.archiveId}><Button type="button" size="xs" disabled={busy} onClick={() => void open(row.archiveId)}>
        {row.importedAt} · #{row.archiveId}</Button>{detail?.id === row.archiveId && body(detail.record)}</div>)}
    </>}
    {error && <p role="alert">{error}</p>}
  </WorkflowDetails>
}
