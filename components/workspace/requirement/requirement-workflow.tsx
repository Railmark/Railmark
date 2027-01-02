'use client'

import dynamic from 'next/dynamic'
import { useMemo, useState } from 'react'
import { ChevronRight, FileText, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { scopeKey } from '@/lib/cloud/scope'
import { latest } from '@/lib/collab/documents'
import { currentMember } from '@/lib/collab/plan'
import { openSession } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { useFlowPreview } from '../collab/flow-preview'
import { runningFlowData } from '../collab/running-flow-data'
import { useRequirementSession } from './collab-launch'
import { useWorkflowRecord, workflowStorageKeys } from './use-workflow-record'
import { WorkflowHistory } from './workflow-history'
import styles from './requirement-detail.module.scss'
import emptyStyles from './requirement-detail-empty.module.scss'

const FlowPreviewCanvas = dynamic(() => import('../collab/flow-preview-canvas'), {
  ssr: false,
  loading: () => <div role="status" className="grid min-h-40 place-items-center text-xs text-muted">{t('正在加载画布…')}</div>,
})

type Props = { compact?: boolean, requirement: Requirement, readOnly: boolean, onLeave?: (navigate: () => void) => void }

export function RequirementWorkflow({ compact, requirement, readOnly, onLeave = navigate => navigate() }: Props) {
  const s = useRequirementSession(requirement.id)
  const teamState = useTeamStore()
  const activeTeam = teamState.teams.find(team => team.id === teamState.activeTeamId)
  const { member } = currentMember(teamState)
  const keys = workflowStorageKeys(requirement, useTeamStore(scopeKey), activeTeam, useIsDesktopRuntime())

  const flows = useMemo(
    () => teamState.workflows.filter(w => w.enabled && w.teamId === teamState.activeTeamId),
    [teamState.workflows, teamState.activeTeamId],
  )
  const recommended = [
    requirement.workflowId,
    teamState.squads.find(sq => sq.id === requirement.squadId)?.defaultWorkflowId,
    flows.find(w => w.isDefault)?.id,
  ].map(id => flows.find(w => w.id === id)).find(Boolean) ?? flows[0]

  const [choice, setChoice] = useState<number>()
  const selectedFlow = flows.find(w => w.id === choice) ?? recommended
  const preview = useFlowPreview(requirement, !s ? selectedFlow : undefined)

  const runtime = useMemo(
    () => s ? runningFlowData(s, member?.id ?? 0) : undefined,
    [s, member?.id],
  )

  const runningMembers = useMemo(() => {
    if (!s) return []
    const ids = new Set(s.stages.flatMap(stage => [stage.actorId, stage.approverId, ...Object.values(stage.targetActors ?? {})]))
    return teamState.actors.filter(a => ids.has(a.id))
  }, [s, teamState.actors])

  const previewMembers = useMemo(() => {
    const data = preview?.preview
    if (!data) return []
    const ids = new Set([data.creatorActorId, ...data.stages.flatMap(stage => [
      stage.actorId, stage.approverId, ...Object.values(stage.targetActors ?? {}),
    ])])
    return teamState.actors.filter(a => ids.has(a.id))
  }, [preview?.preview, teamState.actors])

  if (compact && !s) return <Legacy key={keys.storage} {...keys} readOnly={readOnly} />

  const docChips = s && (
    <div className="flex flex-wrap items-center gap-1.5">
      {(['requirement', 'plan', 'report'] as const).map((kind, index) => {
        const doc = latest(s, kind)
        return (
          <Button key={kind} variant="outline" size="xs" className="w-auto rounded-full px-2.5" disabled={!doc}
            onClick={() => doc && onLeave(() => openSession(s.id, doc.id))}>
            <FileText aria-hidden="true" className="size-3" />
            <span>{[t('需求页'), t('实施方案'), t('验收报告')][index]}{doc ? ` v${doc.version}` : ''}</span>
          </Button>
        )
      })}
    </div>
  )

  const showNotStarted = !s && !readOnly && !requirement.parentId && requirement.state !== 'canceled' && requirement.state !== 'done'

  return (
    <section className={styles.section} aria-label={t('协作进度与交付文档')}>
      <div className={styles.sectionTitle}>
        <h2><Workflow aria-hidden="true" />{t('协作与交付')}</h2>
        {s ? (
          <Button size="xs" variant="secondary" className="ms-auto max-w-full rounded-full" onClick={() => onLeave(() => openSession(s.id))}>
            <span className="truncate">{t('进入协作空间')}</span>
            <ChevronRight aria-hidden="true" />
          </Button>
        ) : !showNotStarted && (
          <span className="text-xs text-muted">{t('尚未启动')}</span>
        )}
      </div>

      {s && runtime ? (
        <div className={emptyStyles.workflowFrame}>
          <FlowPreviewCanvas
            title={s.name}
            stages={s.stages}
            members={runningMembers}
            runtime={runtime}
            detail={index => {
              const node = runtime.nodes[index]
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <span>{node.stage.title}</span>
                      <span className="text-muted">· {node.label}</span>
                    </div>
                    {node.detail && <p className="truncate text-muted">{node.detail}</p>}
                  </div>
                  {docChips}
                </div>
              )
            }}
          />
        </div>
      ) : flows.length > 0 ? (
        <div className={emptyStyles.workflowFrame}>
          <div className={emptyStyles.workflowHead}>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {flows.length > 1 && selectedFlow ? (
                <Select aria-label={t('选择预览编排流')} value={String(selectedFlow.id)} onValueChange={id => setChoice(Number(id))}>
                  <SelectTrigger className="h-7 min-w-0 max-w-60 rounded-full px-2.5 text-xs">
                    <SelectValue><span className="truncate">{selectedFlow.name}</span></SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {flows.map(item => (
                      <SelectItem key={item.id} value={String(item.id)} textValue={item.name}>
                        <span className="truncate text-xs">{item.name}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span className="truncate text-xs font-medium">{selectedFlow?.name}</span>
              )}
              <span className="rounded-full bg-[var(--surface-lane)] px-2 py-0.5 text-[11px] text-muted">{t('待启动预览')}</span>
            </div>
          </div>
          {preview?.preview && preview.plan ? (
            <FlowPreviewCanvas
              key={preview.preview.workflowSnapshot.version}
              steps={preview.plan.steps}
              stages={preview.preview.stages}
              members={previewMembers}
            />
          ) : (
            <div role="status" className="grid min-h-36 place-items-center px-3 text-xs text-muted">
              {preview?.error ? preview.error : t('正在加载预览…')}
            </div>
          )}
        </div>
      ) : (
        <p className="py-1 text-xs text-muted">{t('暂未配置可用编排流')}</p>
      )}

      <Legacy key={keys.storage} {...keys} readOnly={readOnly || requirement.state === 'canceled'} />
    </section>
  )
}

function Legacy({ storage, reqKey, business, lineKey, space, cloudTeamId, readOnly }:
  ReturnType<typeof workflowStorageKeys> & { readOnly: boolean }) {
  const { journals, error } = useWorkflowRecord(storage, reqKey, business, lineKey, space, cloudTeamId)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const req = journals?.req
  if (error || problem) return <p role="alert" className="text-xs text-danger">{problem || error}</p>
  if (!req) return null
  const { run, previous } = req.current()
  return <>
    {req.notice && !done && <div role="status" className="text-xs text-muted">
      {req.notice}
      {req.confirmMigration && !readOnly && <Button type="button" size="xs" variant="outline" disabled={busy} onClick={async () => {
        setBusy(true)
        try { await req.confirmMigration?.(); setDone(true) }
        catch (e) { setProblem(readableError(e)) } finally { setBusy(false) }
      }}>确认脱敏并同步到云端</Button>}
    </div>}
    <WorkflowHistory run={run} previous={previous} journal={req} />
  </>
}
