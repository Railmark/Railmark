import { useEffect, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { ChevronRight } from 'lucide-react'
import { OverflowTip } from '@/components/ui/tip'
import { previewFlow } from '@/lib/collab/plan'
import type { TeamWorkflow } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t, displayError } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { MemberAvatar } from './group-avatar'
import { requirementStateLabel } from '@/lib/constants'
import { previewSteps } from './flow-preview-steps'
import { capabilitySummary } from '@/lib/capabilities/policy'
import styles from './flow-preview.module.scss'

const FlowPreviewCanvas = dynamic(() => import('./flow-preview-canvas'), {
  ssr: false, loading: () => <div role="status" className={styles.pending}>{t('正在加载…')}</div>,
})

type Preview = Awaited<ReturnType<typeof previewFlow>>

export function useFlowPreview(req: Requirement, flow?: TeamWorkflow) {
  const { actors, squads } = useTeamStore()
  const [result, setResult] = useState<{ req: Requirement, flow: TeamWorkflow, preview?: Preview, error?: string }>()
  useEffect(() => {
    if (!flow) return
    let active = true
    setResult(undefined)
    previewFlow(req, flow).then(preview => {
      if (active) setResult({ req, flow, preview })
    }).catch(error => {
      if (active) setResult({ req, flow, error: readableError(error) })
    })
    return () => { active = false }
  }, [req, flow, actors, squads])
  if (result?.req !== req || result.flow !== flow) return undefined
  const data = result.preview
  const plan = data && previewSteps(data.stages, data.workflowSnapshot, actors, req.state)
  return { ...result, plan }
}

export function launchSummary(plan: ReturnType<typeof previewSteps>) {
  return plan.status + (plan.changes ? ' · ' + t('节点通过后，状态变更需确认') : '')
}

export function FlowPreview({ result, children }: { result: ReturnType<typeof useFlowPreview>, children?: ReactNode }) {
  const actors = useTeamStore(state => state.actors)
  const data = result?.preview
  const expanded = !!children
  const [show, setShow] = useState(false)
  const pending = result?.error ? <p role="alert" className="text-xs text-danger">{displayError(result.error)}</p>
    : <p role="status">{t('正在加载…')}</p>
  const ids = new Set(data && [data.creatorActorId, ...data.stages.flatMap(stage => [
    stage.actorId, stage.approverId, ...Object.values(stage.targetActors ?? {}),
  ])])
  const members = actors.filter(actor => ids.has(actor.id))
  const plan = result?.plan
  const graph = data && plan && <FlowPreviewCanvas key={data.workflowSnapshot.version}
    steps={plan.steps} stages={data.stages} members={members} />

  return <div className={expanded ? styles.setup : 'grid min-w-0 gap-2'}>
    <div className="grid min-w-0 content-start gap-3">
      {children}
      {data && plan ? <div className={styles.summary}>
        <span>{t('本次群成员')} · {members.length}</span>
        <div className={styles.members}>
          {members.map(actor => <div key={actor.id} className="flex min-w-0 items-center gap-1">
            <MemberAvatar actor={actor} size={26} />
            <OverflowTip className="truncate">{actor.displayName}</OverflowTip>
            {actor.id === data.creatorActorId && <span className="text-muted">{t('发起人')}</span>}
          </div>)}
        </div>
        {!expanded && plan.steps.some(step => step.confirmation) && <ol className="flex flex-wrap gap-1.5 leading-5">
          {plan.steps.filter(step => step.confirmation).map((step, index) => <li key={index}>
            {index > 0 && <span aria-hidden className="me-1.5 text-muted">→</span>}{step.confirmation}
          </li>)}
        </ol>}
        {!expanded && <p>{launchSummary(plan)}</p>}
        {plan.steps.some(step => step.policy?.capabilities?.length) && <section className="grid gap-1 text-xs">
          <strong>{t('需要本机确认的能力')}</strong>
          {plan.steps.map((step, index) => step.policy?.capabilities?.length
            ? <p key={index}>{step.label} · {capabilitySummary(step.policy)}</p> : null)}
          <p>{t('预览不会执行操作。运行时可选择仅本机比对或允许模型读取指定字段。')}</p>
        </section>}
        {expanded && <FlowNotes snapshot={data.workflowSnapshot} state={result.req.state} />}
      </div> : !expanded && pending}
    </div>
    {expanded ? graph || <div className={styles.pending}>{pending}</div> : plan && data && <div className="grid min-w-0 gap-2">
      <button type="button" aria-expanded={show} className={styles.toggle} onClick={() => setShow(!show)}>
        <ChevronRight size={14} aria-hidden />
        {t('查看编排步骤 · {0}', plan.steps.length)}
      </button>
      {show && <>{graph}<FlowNotes snapshot={data.workflowSnapshot} state={result.req.state} /></>}
    </div>}
  </div>
}

function FlowNotes({ snapshot, state }: { snapshot: Preview['workflowSnapshot'], state: string }) {
  const { triggerState, skipReasons, skipped, skippedIds } = snapshot
  return <div className="grid min-w-0 gap-1 text-xs leading-5 wrap-anywhere text-muted">
    {triggerState && <p>
      {t('入口状态为「{0}」', requirementStateLabel(triggerState))}
      {triggerState === state && ' · ' + t('当前状态与入口一致')}
    </p>}
    {!!skipped.length && <p>{t('本次跳过')} · {skipped.map((name, i) => {
      const reason = skipReasons?.[skippedIds[i]]?.split(' · ').map(displayError).join(' · ')
      return name + (reason ? '（' + reason + '）' : '')
    }).join('、')}</p>}
    {snapshot.cloud && <p>{snapshot.allowInvites === false ? t('此群关闭临时邀请') : t('群成员可临时邀请真人')}</p>}
    <p>{snapshot.allowGuestBots === false ? t('此群关闭临时 Bot 咨询') : t('可临时咨询团队直连 Bot')}</p>
  </div>
}
