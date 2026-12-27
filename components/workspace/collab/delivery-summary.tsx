import { useMemo } from 'react'
import { ArrowLeft, ArrowUpRight, CircleCheck, FileText, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { sessionProgress } from '@/lib/collab/session-progress'
import { requirementStateLabel } from '@/lib/constants'
import { useWorkspace as useStore } from '@/lib/workspace-store'
import { t } from '@/lib/i18n'
import { actorName, useSession } from './context'
import { QueueToggle } from './session-queue'
import { FlowStateAction } from './flow-state-action'

export function DeliverySummary() {
  const view = useSession()
  const { session, myActorId, drawer, setDrawer } = view
  const req = useStore(s => s.data?.requirements.find(r => r.id === session.requirementId))
  const { completion, nodes } = useMemo(() => sessionProgress(session, myActorId), [session, myActorId])
  if (!completion) return null
  const { documents, approvals, openFindings, outputs, finishedAt } = completion
  const terminal = nodes[session.stageIndex]
  const result = terminal?.approval ?? terminal?.output
  const acceptance = terminal?.stage.slot === 'review' && terminal.output?.type === 'human' &&
    completion.outputs.includes(terminal.output) ? terminal.output : undefined
  const records = acceptance ? [...approvals, acceptance] : approvals
  const unchecked = outputs.filter(m => m.unverifiedItems?.length)
  return <>
    <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-3">
      <QueueToggle />
      <Button size="sm" variant="ghost" data-canvas-back onClick={() => view.showDelivery(false)}>
        <ArrowLeft />{t('返回对话')}
      </Button>
      <strong className="min-w-0 flex-1 truncate">{session.name}</strong>
      <Button size="icon-sm" variant="ghost" title={t('动态与资料')} aria-expanded={!!drawer}
        onClick={() => setDrawer(drawer ? undefined : 'activity')}><PanelRight /></Button>
    </header>
    <ScrollArea className="min-h-0 flex-1">
      <article className="mx-auto grid w-full max-w-2xl gap-5 p-6 text-sm wrap-anywhere">
        <p className="flex items-center gap-2 text-success-soft-foreground"><CircleCheck size={18} />
          {acceptance ? t('人工验收已通过') : t('流程已完成')}
        </p>
        <h2 className="text-xl font-semibold">{session.name}</h2>
        <p className="text-xs text-muted">{[result && actorName(view, result.actorId),
          finishedAt && new Date(finishedAt).toLocaleString(),
          t('已完成 {0} 步', nodes.filter(n => n.status === 'completed').length)].filter(Boolean).join(' · ')}</p>
        {result && (terminal.approval || completion.outputs.includes(result)) &&
          <p className="whitespace-pre-wrap">{result.text}</p>}
        {documents.length > 0 && <section className="grid min-w-0 gap-2">
          <h3 className="font-semibold">{t('最终交付')}</h3>
          {documents.map(doc => <button type="button" key={doc.id} onClick={() => view.openDoc(doc)}
            className="flex items-center gap-3 rounded-xl border border-border p-3 text-start hover:bg-default">
            <FileText className="shrink-0" size={19} />
            <span className="grid min-w-0 flex-1 gap-1">
              <strong>{doc.title} v{doc.version}</strong>
              <span className="text-xs text-muted">{actorName(view, doc.actorId)} · {new Date(doc.createdAt).toLocaleString()}</span>
            </span><ArrowUpRight size={16} />
          </button>)}
        </section>}
        {(view.staleReport || view.staleQuestions) && <p className="text-xs text-muted">
          {t('此处展示完成时的记录。当前需求或验收依据已有变化。')}
        </p>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <strong>{t('关联需求')}</strong>
          {req ? <Button variant="ghost" size="sm" onClick={() => view.openRequirement(req.id)}>
            {session.requirementKey} · {requirementStateLabel(req.state)}<ArrowUpRight />
          </Button> : session.requirementKey}
        </div>
        <FlowStateAction session={session} />
        {openFindings.length > 0 && <section className="grid gap-2">
          <h3 className="font-semibold">{t('尚未关闭的评审意见')}</h3>
          <ul className="ms-5 list-disc space-y-1">{openFindings.map(item => <li key={item.id}>{item.text}</li>)}</ul>
        </section>}
        {unchecked.length > 0 && <section className="grid gap-2">
          <h3 className="font-semibold">{t('各步骤当时未核对的内容')}</h3>
          {unchecked.map(m => {
            const origin = session.docs.find(doc => doc.id === m.docId)
            return <div key={m.id}>
              <button className="mb-1 flex max-w-full items-center gap-1 text-start text-xs text-muted hover:text-foreground"
                type="button" onClick={() => view.back(m.id)}>
                {origin ? origin.title + ' v' + origin.version : session.stages[m.stageIndex!]?.title}
                {' · '}{new Date(m.createdAt).toLocaleString()}<ArrowUpRight size={14} />
              </button>
              <ul className="ms-5 list-disc space-y-1">
                {[...new Set(m.unverifiedItems)].map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
          })}
        </section>}
        {records.length > 0 && <details>
          <summary className="cursor-pointer font-semibold">{t('审批与验收记录')}</summary>
          {records.map(m => <button type="button" key={m.id} onClick={() => view.back(m.id)}
            className="mt-2 block w-full rounded-lg p-2 text-start hover:bg-default">
            <span className="block text-xs text-muted">{actorName(view, m.actorId)} · {new Date(m.createdAt).toLocaleString()}</span>
            {m.text}
          </button>)}
        </details>}
      </article>
    </ScrollArea>
  </>
}
