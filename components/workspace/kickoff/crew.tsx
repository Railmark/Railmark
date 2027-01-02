'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { useIsMobile } from '@/lib/use-mobile'
import { readPreviewPolicies } from '@/lib/collab/plan'
import { compile } from '@/lib/kickoff/arrangement'
import { type Arrangement, type Draft } from '@/lib/kickoff/draft'
import { saveDraft } from '@/lib/kickoff/storage'
import { materialize } from '@/lib/kickoff/requirement'
import type { Workspace } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { BotBuilder, WorkflowBuilder } from './builder'
import { ActorPicker, FlowPicker } from './crew-picker'
import { Summary, roles, type Pane, type Plan } from './crew-summary'
import { Manual, ReviewPlan } from './preview'
import type { WizardState } from './use-wizard'
import styles from './crew.module.scss'
import { t } from '@/lib/i18n'

type Props = { wizard: WizardState; onPause: () => void; onConnectAgent?: () => void }
type Prepared = { draft: Draft; workspace: Workspace; plan?: Plan; state?: string; error?: string }

// Show the effective stages, including inherited approvals, before requesting
// the final repository and branch checks. Ignore responses for older choices.
function useStages({ d, workspace, plan }: WizardState) {
  const [ready, setReady] = useState<Prepared>()
  const final = d.phase === 'preview'
  useEffect(() => {
    const a = d.arrangement
    if (final || !a || !d.owner || d.manual) return
    let cancelled = false
    const epoch = generation()
    async function prepare(arrangement: Arrangement) {
      const req = materialize(d, workspace)
      const policies = await readPreviewPolicies(req)
      if (cancelled) return
      ensureCurrent(epoch)
      const plan = compile(d, req, arrangement, policies)
      setReady({ draft: d, workspace, plan, state: req.state })
    }
    void prepare(a).catch(e => {
      if (!cancelled) setReady({ draft: d, workspace, error: readableError(e) })
    })
    return () => { cancelled = true }
  }, [d, workspace, final])
  if (final) return { plan: plan?.plan, state: plan?.req.state, error: undefined }
  return ready?.draft === d && ready.workspace === workspace ? ready : undefined
}

function Footer({ wizard: w, onPause, onConnectAgent, back }: Props & { back: () => void }) {
  const { busy, d, plan } = w
  const final = d.phase === 'preview'
  // Preview and confirm share a position. A second click on Preview must never start work.
  const [armed, arm] = useState<string>()
  const revision = final && !busy && plan?.signature === d.proposalHash ? d.previewRequest : undefined
  useEffect(() => {
    arm(undefined)
    if (!revision) return
    const timer = window.setTimeout(() => arm(revision), 350)
    return () => window.clearTimeout(timer)
  }, [revision])
  const cloudDraft = w.team.source === 'cloud' && d.arrangement && !d.arrangement.source
  const needsChoice = !d.manual && !d.arrangement
  const note = !w.hasOwner ? t('请选择负责人。') :
    !w.agent ? t('请先连接 AI 助手，安排将保留为草稿。') :
    cloudDraft ? t('云端仅支持团队流程。请选择团队流程或改走人工。') :
    !final ? t('开始执行后才会分派任务。') :
    !plan ? t('继续前请重新核对方案。') :
    plan.mode === 'manual' ? t('确认后交给负责人，不启动 Bot。') :
    plan.mode === 'waiting' ? t('首步等待人工确认，不立即执行 Bot。') :
    t('确认后立即请求启动首个 Bot。')
  return <>
    <p>{note}</p>
    {!w.agent && (
      <Button type="button" className={styles.subtle} variant="secondary" size="xs" disabled={busy}
        onClick={onConnectAgent ?? onPause}>
        {t('连接 AI 助手')}
      </Button>
    )}
    {!final ? <>
      <Button className={styles.subtle} variant="secondary" disabled={busy} onClick={onPause}>
        {t('稍后安排')}
      </Button>
      <Button className={styles.primary} disabled={busy || !w.hasOwner || !!needsChoice} onClick={() => {
        back()
        w.review(d.manual ? undefined : d.arrangement)
      }}>{t('预览开工')}<ArrowRight /></Button>
    </> : <>
      {!d.request && <Button className={styles.subtle} variant="secondary" disabled={busy} onClick={() => {
        back()
        w.setPlan(undefined)
        w.patch({ phase: 'flows', proposalHash: undefined, previewRequest: undefined })
      }}><ArrowLeft />{t('调整安排')}</Button>}
      {!plan || plan.signature !== d.proposalHash ?
        <Button className={styles.primary} disabled={busy} onClick={() => w.review(d.arrangement)}>
          {t('重新核对方案')}
        </Button> : cloudDraft ?
          <Button className={styles.primary} disabled={busy} onClick={() => w.review(undefined, { diff: undefined })}>
            {t('人工开工预览')}
          </Button> :
          <Button className={styles.primary} disabled={busy || !w.agent || !armed || armed !== revision} onClick={w.confirm}>
            {plan.mode === 'coder' ? t('开始执行并启动开发助手') : t('开始执行')}
          </Button>}
    </>}
  </>
}

export function CrewDialog({ wizard: w, onPause, onConnectAgent }: Props) {
  const { d, busy } = w
  const final = d.phase === 'preview'
  const ready = useStages(w)
  const [pane, setPane] = useState<Pane>({ kind: 'main' })
  const compact = useIsMobile()
  const showPanel = !compact || pane.kind !== 'main'
  const [footer, setFooter] = useState<HTMLElement | null>(null)
  const rows = roles(w, ready?.plan)
  const role = pane.kind === 'role' ? rows.find(row => row.key === pane.key) : undefined
  const main = pane.kind === 'main' || pane.kind === 'view'
  const graph = main && !!ready?.plan
  const building = ['edit', 'add', 'bot'].includes(pane.kind)
  const missing = !final && !d.manual && !d.arrangement
  const preparing = busy && (d.phase === 'people' || (missing && main))
  const error = w.error || ready?.error
  function show(next: Pane) {
    w.setError('')
    setPane(next)
  }
  const back = () => show({ kind: 'main' })
  function apply(changes: Partial<Draft>) {
    void w.action(async check => {
      const next = await saveDraft(w.scope, { ...d, phase: 'flows', diff: undefined, ...changes })
      check()
      back()
      return next
    })
  }
  function onSave(arrangement: Arrangement) {
    apply({ arrangement, manual: false, reason: t('仅此需求的临时流程。') })
  }
  function cancel() {
    if (busy) return
    if (building) back()
    else onPause()
  }
  const common = { w, show, apply }
  const builder = { w, onSave, footer, onBack: back }
  function panel() {
    if (pane.kind === 'bot' && d.arrangement) {
      return <BotBuilder {...builder} arrangement={d.arrangement} nodeId={pane.node} ai={pane.ai}
        onBack={() => show({ kind: 'role', key: 'node-' + pane.node })} />
    }
    if (pane.kind === 'edit' || pane.kind === 'add') {
      return <WorkflowBuilder {...builder} initial={pane.kind === 'edit' ? d.arrangement : undefined} />
    }
    if (role) return <ActorPicker {...common} role={role} key={role.key} />
    if (pane.kind === 'new' || pane.kind === 'flows' || missing)
      return <FlowPicker {...common} create={pane.kind === 'new'} />
    if (d.manual) return <Manual w={w} />
    if (ready?.plan) return <ReviewPlan w={w} plan={ready.plan} state={ready.state!} />
    return <p className="m-auto text-muted" role="status">
      {!w.hasOwner ? t('先选择负责人。') :
        error ? t('请核对人员和流程。') :
        final ? t('请重新核对已保存的方案。') :
        t('正在生成流程预览…')}
    </p>
  }
  return <Dialog open onOpenChange={open => { if (!open) cancel() }}>
    <DialogContent scroll="inside" className={styles.dialog} showCloseButton={false} aria-busy={busy}>
      <header>
        <DialogTitle>{final ? t('开始执行') : t('安排执行')}</DialogTitle>
        <OverflowTip as="p" className="truncate">{d.title}</OverflowTip>
        {busy && <Spinner aria-label={t('处理中')} className="ms-auto shrink-0" />}
        <Button type="button" size="icon-xs" variant="secondary" className={`${styles.subtle} ms-auto`}
          aria-label={t('关闭')} disabled={busy} onClick={cancel}><X /></Button>
      </header>
      {error && <p role="alert" className={styles.alert}>{error}</p>}
      {missing && main && !preparing && <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-muted">{t('可重新推荐、选择已有流程或改走人工。')}</p>
        <Button variant="ghost" size="xs" disabled={!w.agent || busy}
          onClick={() => { back(); w.prepare() }}><RefreshCw />{t('重新推荐')}</Button>
        <Button variant="secondary" size="xs" disabled={busy}
          onClick={() => apply({ manual: true, reason: undefined })}>{t('改走人工')}</Button>
      </div>}
      {preparing ? <div role="status" className="flex flex-1 items-center justify-center gap-2 text-muted">
        {t('正在匹配交付流程、人员与 Bot…')}
      </div> : <div className={styles.split}>
        {(!compact || !showPanel) &&
          <Summary w={w} pane={pane} show={show} rows={rows} plan={ready?.plan} locked={busy || building} />}
        {/* Avoid mounting scroll and diagram observers against a display:none viewport. */}
        {showPanel && <section className={styles.pane} data-graph={graph}>{panel()}</section>}
      </div>}
      <footer className={styles.footer} ref={setFooter}>
        {!building && <>
          {pane.kind !== 'main' && <Button className={`${styles.mobile} ${styles.subtle}`} variant="secondary"
            disabled={busy} onClick={back}><ArrowLeft />{t('返回')}</Button>}
          <div className={pane.kind === 'main' ? 'contents' : `contents ${styles.wide}`}>
            <Footer wizard={w} onPause={onPause} onConnectAgent={onConnectAgent} back={back} />
          </div>
        </>}
      </footer>
    </DialogContent>
  </Dialog>
}
