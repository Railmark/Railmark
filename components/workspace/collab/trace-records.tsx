import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { traceRecords, traceReferences } from '@/lib/collab/trace'
import { useWorkspace as useWorkspaceStore } from '@/lib/workspace-store'
import { t } from '@/lib/i18n'
import { MessageReferences } from './message-references'
import { actorName, useSession } from './context'
import styles from './inspector.module.scss'

type Record = ReturnType<typeof traceRecords>[number]

export function TraceRecords({ search }: { search: string }) {
  const view = useSession()
  const { session } = view
  const requirement = useWorkspaceStore(s => s.data?.requirements.find(r => r.id === session.requirementId))
  const records = useMemo(() => traceRecords(session, requirement), [session, requirement])
  const visible = records.filter(row => !search || JSON.stringify(row).toLowerCase().includes(search))
  const references = useMemo(() => traceReferences(session, view.room?.messages ?? []), [session, view.room?.messages])
    .filter(item => !search || item.source.text.toLowerCase().includes(search))
  if (!visible.length && !references.length) return <p className="text-xs text-muted">{t('未找到匹配的记录')}</p>
  return <>
    {visible.map((row, i) => <Trace key={row.source.id + ':' + i} row={row} />)}
    {references.map(({ source }) => <section key={source.id} className={styles.event}>
      <strong>{t('消息引用')} · {actorName(view, source.actorId)}</strong>
      <p className="whitespace-pre-wrap wrap-anywhere"><MessageReferences text={source.text} /></p>
      <Button size="xs" variant="ghost" onClick={() => {
        view.setDrawer(undefined)
        view.select(session.id, undefined, source.id)
      }}>{t('查看原消息')}</Button>
    </section>)}
  </>
}

function Trace({ row }: { row: Record }) {
  const view = useSession()
  const { source, doc, baseline, acceptance, stale } = row
  const jump = (id: string) => {
    view.setDrawer(undefined)
    view.select(view.session.id, undefined, id)
  }
  return <section className={styles.event}>
    <strong>{source.actorId ? actorName(view, source.actorId) : view.session.requirementKey}</strong>
    {source.question && <p>{source.question}</p>}
    <p className="whitespace-pre-wrap wrap-anywhere">{source.text}</p>
    {source.id ? <Button size="xs" variant="ghost" onClick={() => jump(source.id!)}>{t('查看原消息')}</Button>
      : <Button size="xs" variant="ghost" onClick={() => view.openRequirement(view.session.requirementId)}>
        {t('查看需求')}
      </Button>}
    {stale && <p className="text-warning">{t('需求依据已失效')}</p>}
    {(!doc || !baseline.length) && <p className="text-muted">{t('需求条款待核对')}</p>}
    {baseline.map(r => <Button key={r.anchor} size="xs" variant="ghost" className="max-w-full justify-start"
      onClick={() => view.openDoc(doc!, undefined, r.anchor)}>
      <span className="truncate">{r.anchor} · v{doc!.version} · {r.text}</span>
    </Button>)}
    {!acceptance.length && <p className="text-muted">{t('验收关联待核对')}</p>}
    {acceptance.map(ac => <div key={ac.anchor} className="grid gap-2 border-t border-default pt-2">
      <Button size="xs" variant="ghost" className="max-w-full justify-start"
        onClick={() => view.openDoc(doc!, undefined, ac.anchor)}>
        <span className="truncate">{ac.tag ?? ac.anchor} · v{doc!.version} · {ac.text}</span>
      </Button>
      {!ac.tasks.length && <p className="text-muted">{t('任务关联待核对')}</p>}
      {ac.tasks.map(({ task, messageId, targets }) => <div key={messageId + task.id} className="grid gap-1">
        <Button size="xs" variant="ghost" className="max-w-full justify-start" onClick={() => jump(messageId)}>
          <span className="truncate">{task.id} · {task.text}</span>
        </Button>
        {targets.map(({ target, copy, coderId, testerId, evidence }) => <div key={target} className="grid gap-1 wrap-anywhere">
          {copy && coderId ? <>
            <Button size="xs" variant="ghost" onClick={() => jump(coderId)}>
              #{target} · {copy.existing ? t('原分支验真') : t('交付副本')} · v{copy.revision}
            </Button>
            <p>{copy.artifact} · {copy.base}</p>
            {copy.diffDigest && <p>{t('差异摘要')} · {copy.diffDigest}</p>}
            {copy.scope && <p>{t('{0} 个文件 · {1} 个目录 · {2} 个测试文件', copy.scope.files, copy.scope.modules, copy.scope.tests)}
              {' · +' + copy.scope.added + ' / −' + copy.scope.removed}</p>}
          </> : <p>{t('交付待核对')} · #{target}</p>}
          {testerId && <Button size="xs" variant="ghost" onClick={() => jump(testerId)}>{t('独立测试回执')}</Button>}
          {evidence.map((run, i) => <p key={i}>{run.command} · {t('退出值')} {run.exitCode} · {ac.tag}</p>)}
        </div>)}
      </div>)}
      {ac.report && <Button size="xs" variant="ghost" onClick={() => view.openDoc(ac.report!, undefined, ac.anchor)}>
        {ac.report.title} · v{ac.report.version} · {ac.anchor}
      </Button>}
      <p>{t(ac.verified ? '已通过' : ac.stale ? '旧版证据已失效' : '验收结果待核对')}</p>
    </div>)}
  </section>
}
