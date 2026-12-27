'use client'

import { useState } from 'react'
import { Check, ChevronRight, FileText, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { scopeKey } from '@/lib/cloud/scope'
import { openSession } from '@/lib/collab/store'
import { latest } from '@/lib/collab/documents'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import styles from './requirement-detail.module.scss'
import { WorkflowHistory } from './workflow-history'
import { useWorkflowRecord, workflowStorageKeys } from './use-workflow-record'
import { useRequirementSession } from './collab-launch'

type Props = { compact?: boolean, requirement: Requirement, readOnly: boolean, onLeave?: (navigate: () => void) => void }

export function RequirementWorkflow({ compact, requirement, readOnly, onLeave = navigate => navigate() }: Props) {
  const s = useRequirementSession(requirement.id)
  const activeTeam = useTeamStore(st => st.teams.find(team => team.id === st.activeTeamId))
  const actors = useTeamStore(st => st.actors)
  const keys = workflowStorageKeys(requirement, useTeamStore(scopeKey), activeTeam, useIsDesktopRuntime())
  const owner = actors.find(a => a.id === (s?.gate?.ownerActorId ?? s?.stages[s.stageIndex]?.actorId))
  if (compact && !s) return <Legacy key={keys.storage} {...keys} readOnly={readOnly} />
  return <section className={styles.section} aria-label={t('协作进度与交付文档')}>
    <div className={styles.sectionTitle}>
      <h2><Workflow aria-hidden="true" />{t('协作与交付')}</h2>
      {s ? <Button size="xs" variant="secondary" className="ms-auto max-w-full rounded-full" onClick={() => onLeave(() => openSession(s.id))}>
        <span className="truncate">{s.name}</span><ChevronRight />
      </Button> : <span className="pe-[9px] text-xs text-muted">{t('尚未启动')}</span>}
    </div>
    {s && <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
      {s.stages.map((stage, i) => <span key={i} className="inline-flex items-center gap-1 wrap-anywhere"
        aria-current={i === s.stageIndex ? 'step' : undefined}>
        {i > 0 && <ChevronRight size={12} />}{stage.title}
        {i < s.stageIndex || s.status === 'completed' ? <Check size={12} className="text-success" /> :
          i === s.stageIndex && <strong className="text-accent-soft-foreground">{owner?.displayName}</strong>}
      </span>)}
    </div>}
    {s && <div className="mt-2 flex flex-wrap gap-1.5">
      {(['requirement', 'plan', 'report'] as const).map((kind, index) => {
        const doc = s && latest(s, kind)
        return <Button key={kind} variant="outline" size="xs" className="flex-1 rounded-full" disabled={!doc}
          onClick={() => s && doc && onLeave(() => openSession(s.id, doc.id))}>
          <FileText />{[t('需求页'), t('实施方案'), t('验收报告')][index]}{doc && ' v' + doc.version}
        </Button>
      })}
    </div>}
    <Legacy key={keys.storage} {...keys} readOnly={readOnly || requirement.state === 'canceled'} />
  </section>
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
