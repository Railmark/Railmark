import { ChevronRight, ChevronsUpDown, FolderGit2, GitBranch, ListChecks, Network, Plus, UserRound, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { label as l } from '@/lib/kickoff/draft'
import type { Preview } from '@/lib/kickoff/controller'
import { deliveryId } from '@/lib/orchestration/delivery'
import { MemberAvatar } from '../collab/group-avatar'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import type { WizardState } from './use-wizard'
import styles from './crew.module.scss'

export type Field = 'owner' | 'product' | 'engineer'
export type Role = {
  key: string
  label: string
  field?: Field
  node?: string
  actor?: number
}
export type Pane =
  | { kind: 'main' | 'view' | 'flows' | 'new' | 'add' | 'edit' }
  | { kind: 'role'; key: string }
  | { kind: 'bot'; node: string; ai: boolean }
export type Plan = NonNullable<Preview['plan']>

export function roles({ d }: WizardState, plan?: Plan) {
  const rows: Role[] = [{ key: 'owner', field: 'owner', label: l('负责人', 'Owner'), actor: d.owner }]
  const flow = d.arrangement?.flow
  const nodes = plan
    ? plan.stages.flatMap(stage => {
      const node = flow?.nodes.find(n => n.id === stage.id)
      return node ? [{ ...node, actor: stage.actorId, slot: stage.slot }] : []
    })
    : flow?.nodes.filter(n => n.data.kind !== 'trigger').map(n => ({
      ...n, actor: d.arrangement?.assignments?.[n.id] ?? n.data.botActorId, slot: '',
    }))
  for (const { id, data, actor, slot } of nodes ?? []) {
    const label = slot === 'coder' ? l('研发实现', 'Development')
      : slot === 'tester' ? l('独立测试', 'Independent tests') : data.title
    rows.push({ key: 'node-' + id, node: id, label, actor })
  }
  const freeze = plan?.stages.find(s => s.slot === 'freeze')
  const review = plan?.stages.find(s => s.slot === 'review' && !flow?.nodes.some(n => n.id === s.id))
  rows.push(
    { key: 'product', field: 'product', label: l('产品确认人', 'Product reviewer'), actor: d.product ?? freeze?.actorId },
    { key: 'engineer', field: 'engineer', label: l('研发接收人', 'Engineering contact'), actor: d.engineer },
  )
  if (review && review.actorId !== d.engineer && review.actorId !== d.owner) {
    rows.push({ key: 'review', label: review.title, actor: review.actorId })
  }
  return d.phase === 'preview' ? rows.filter(row => row.node || row.actor || row.field === 'owner') : rows
}

function Targets({ w, plan }: { w: WizardState; plan?: Plan }) {
  const { d } = w
  const cloud = w.team.source === 'cloud'
  const projects = w.plan?.req.projects
  return <div className={styles.more}>
    <h4>{l('目标仓库', 'Target repositories')}</h4>
    {d.targets.length === 0 && <p>{l('无目标仓库', 'No target repository')}</p>}
    {d.targets.map((p, i) => {
      const project = projects?.find(q => q.projectId === p.projectId && q.directoryId === p.directoryId && q.group === p.group)
      const name = project?.projectName || p.name
      const key = deliveryId({ ...p, projectName: name }, cloud)
      return <div key={i} className="mt-2">
        <div className="flex flex-wrap items-center gap-x-2">
          <FolderGit2 size={14} /><span>{name}</span>
          <GitBranch className="text-muted" size={14} /><span className="text-muted">{p.branch}</span>
          {p.group && <span className="text-muted">{p.group}</span>}
        </div>
        {plan?.stages.map(s => {
          const actor = plan.actors.find(a => a.id === s.targetActors?.[key])
          return actor && <p key={s.id}>{s.title} · {actor.displayName}</p>
        })}
      </div>
    })}
    {!!d.arrangement?.bots.length && <>
      <h4 className="mt-3">{cloud ? l('专用 Bot 草稿', 'Private bot drafts') :
        l('本次将创建的专用 Bot', 'Private bots to create')} · {d.arrangement.bots.length}</h4>
      {d.arrangement.bots.map(b => <details key={b.id}>
        <summary>{b.displayName} · {b.botEngine && BOT_ENGINE_LABELS[b.botEngine]}</summary>
        <p className="whitespace-pre-wrap">{b.botPrompt}</p>
      </details>)}
    </>}
    <details>
      <summary>{l('验收条件', 'Acceptance criteria')}</summary>
      <p className="whitespace-pre-wrap">{d.acceptance}</p>
    </details>
  </div>
}

export function Summary({ w, pane, show, rows, plan, locked }: {
  w: WizardState; pane: Pane; show: (next: Pane) => void; rows: Role[]; plan?: Plan; locked: boolean
}) {
  const { d, agent, state, team } = w
  const final = d.phase === 'preview'
  const a = d.arrangement
  const actors = plan?.actors ?? [...state.actors.filter(v => v.teamId === team.id && v.enabled), ...a?.bots ?? []]
  const title = a?.flow.name || (d.manual ? l('人工处理', 'Manual handoff') : l('选择交付流程', 'Choose workflow'))
  const status = a && !a.source ? l('草稿', 'Draft') :
    a && a.flow.id === d.recommended ? l('推荐', 'Recommended') : ''
  const flow = <>
    {d.manual ? <UserRound size={16} /> : <Workflow size={16} />}
    <OverflowTip as="strong" className="truncate">{title}</OverflowTip>
    <small>{status}</small>
    {!final && <ChevronsUpDown className="text-muted" size={14} />}
  </>
  return <section className={styles.summary}>
    <div className={styles.section}>
      <h3>{final ? l('开工预览', 'Kickoff preview') : l('交付流程', 'Workflow')}</h3>
      {!final && <Button size="xs" variant="ghost" className={styles.tool} disabled={locked}
        onClick={() => show({ kind: 'new' })}><Plus />{l('新建流程', 'New workflow')}</Button>}
    </div>
    {final ? <div className={styles.flow}>{flow}</div> :
      <button type="button" aria-label={l('交付流程', 'Workflow')} className={styles.flow} disabled={locked}
        onClick={() => show({ kind: 'flows' })}>{flow}</button>}
    {!final && d.reason && <div className={styles.reason}>
      <BotEngineIcon engine={agent?.provider === 'codex' || agent?.provider === 'claude' ? agent.provider : undefined}
        className="mt-0.5 size-4 shrink-0" />
      <OverflowTip as="p">{d.reason}</OverflowTip>
    </div>}
    {a && <Button variant="ghost" size="xs" className={`${styles.tool} ${styles.mobile} mt-1 self-start`}
      onClick={() => show({ kind: 'view' })}><Network />{l('查看流程画布', 'View workflow')}<ChevronRight /></Button>}
    <div className={`${styles.section} mt-4`}>
      <h3>{l('人员安排', 'People and bots')}</h3>
      {!final && a && <Button size="xs" className={styles.tool} variant="ghost" disabled={locked}
        onClick={() => show({ kind: 'edit' })}><ListChecks />{l('编辑流程', 'Edit workflow')}</Button>}
    </div>
    <ScrollArea key={final ? 'final' : 'assign'} className="flex-1"
      viewportProps={{ 'aria-label': l('人员安排', 'People and bots'), role: 'region', size: 5 }}>
      <div className={final && rows.length > 4 ? styles.compact : 'grid gap-1'}>
        {rows.map(row => {
          const actor = actors.find(h => h.id === row.actor)
          const draft = a?.bots.some(b => b.id === actor?.id)
          const active = pane.kind === 'role' ? row.key === pane.key : pane.kind === 'bot' && row.node === pane.node
          const missing = row.actor || row.node ? l('需重新选择', 'Select again') :
            row.field === 'owner' ? l('请选择', 'Select') : l('沿用现有规则', 'Use defaults')
          const content = <>
            <span>{row.label}</span>
            {actor ? <MemberAvatar actor={actor} size={26} /> : <UserRound size={18} className="text-muted" />}
            <strong>{actor?.displayName || missing}</strong>
            {draft ? <small>{l('草稿', 'Draft')}</small> :
              !final && <ChevronRight size={14} className="text-muted" />}
          </>
          if (final || (!row.node && !row.field)) return <div key={row.key} className={styles.role}>{content}</div>
          return <button type="button" disabled={locked} className={styles.role} aria-pressed={active} key={row.key}
            onClick={() => show({ kind: 'role', key: row.key })}>{content}</button>
        })}
      </div>
      {final && <Targets w={w} plan={plan} />}
    </ScrollArea>
  </section>
}
