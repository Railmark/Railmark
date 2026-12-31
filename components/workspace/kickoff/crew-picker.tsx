import { ArrowLeft, Check, ChevronRight, GitPullRequest, Plus, Search, Sparkles, UserRound, Workflow } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { readableError } from '@/lib/utils'
import type { BotEngine, TeamActor } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { allowsHumanExecution } from '@/lib/collab/node-assignments'
import { isolatedEngine } from '@/lib/consult/labels'
import { digest, existing } from '@/lib/kickoff/arrangement'
import { actorChoices, assignActor, roleFor } from '@/lib/kickoff/builder'
import { createFlow } from '@/lib/kickoff/controller'
import { label as l, type Draft } from '@/lib/kickoff/draft'
import { stale } from '@/lib/kickoff/requirement'
import { MemberAvatar } from '../collab/group-avatar'
import type { WizardState } from './use-wizard'
import type { Pane, Role } from './crew-summary'
import styles from './crew-list.module.scss'
import s from './crew.module.scss'

type Props = {
  w: WizardState
  show: (pane: Pane) => void
  apply: (changes: Partial<Draft>) => void
}
function PaneHeader({ title, children, show }: { title: string; children?: ReactNode; show: Props['show'] }) {
  return <div className={styles.bar}>
    <h3>{title}</h3>{children}
    <Button size="icon-xs" variant="ghost" className={s.wide} title={l('返回', 'Back')}
      onClick={() => show({ kind: 'main' })}><ArrowLeft /></Button>
  </div>
}

function options(w: WizardState, role: Role) {
  const { humans, squad, d, issue } = w
  try {
    if (!role.node || !d.arrangement) return {
      actors: role.field === 'owner' && squad ? humans.filter(h =>
        squad.actorIds.includes(h.id) || issue?.assigneeActorId === h.id) : humans,
    }
    return {
      slot: roleFor(d, d.arrangement, role.node),
      actors: actorChoices(d, d.arrangement, role.node).sort((a, b) => a.kind.localeCompare(b.kind)),
    }
  } catch (error) {
    return { actors: [], error: readableError(error) }
  }
}

function describe({ state, team, d }: WizardState, actor: TeamActor) {
  const draft = d.arrangement?.bots.some(b => b.id === actor.id)
  const squads = state.squads.filter(s => s.teamId === team.id && s.actorIds.includes(actor.id))
  const tags = actor.kind === 'bot' ? [draft ? l('草稿', 'Draft') : l('已有 Bot', 'Team bot'),
    actor.botEngine && BOT_ENGINE_LABELS[actor.botEngine]] : actor.jobs ?? []
  return [...tags, ...squads.map(q => q.name)].filter(Boolean).join(' · ') || l('团队成员', 'Team member')
}

export function ActorPicker({ w, role, show, apply }: Props & { role: Role }) {
  const [term, search] = useState('')
  const { d, busy } = w
  const { actors, slot, error } = options(w, role)
  const bot = !!slot && slot !== 'review' && slot !== 'freeze'
  const onlyBot = slot && !allowsHumanExecution(slot)
  const hint = onlyBot ? l('搜索 Bot 或引擎', 'Search bots or engines') :
    bot ? l('搜索成员或 Bot', 'Search members or bots') : l('搜索姓名、岗位或小队', 'Search name, job or squad')
  const visible = actors.map(a => ({ a, text: describe(w, a) }))
    .filter(({ a, text }) => (a.displayName + ' ' + text).toLowerCase().includes(term.trim().toLowerCase()))
  const title = bot && !onlyBot ? l('选择执行人员或 Bot', 'Choose a member or bot') :
    l('选择', 'Choose ') + role.label + (onlyBot ? ' Bot' : '')
  function choose(id: number) {
    try {
      if (role.node && d.arrangement) {
        apply({ arrangement: assignActor(d, d.arrangement, role.node, id) })
      } else if (role.field === 'owner') apply({ owner: id, ownerReason: l('已手动选择负责人。', 'Owner selected manually.') })
      else if (role.field) apply({ [role.field]: id })
    } catch (error) {
      w.setError(readableError(error))
    }
  }
  return <>
    <PaneHeader title={title} show={show}>
      <label className={styles.search}>
        <Search size={16} aria-hidden />
        <Input type="search" placeholder={hint} aria-label={hint} value={term} onChange={e => search(e.target.value)} />
      </label>
    </PaneHeader>
    {onlyBot && <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 px-1 text-muted">
      <p>{l('这项任务需要执行 Bot。也可将整条需求交给负责人。', 'This task needs a bot. The owner can take over the whole issue.')}</p>
      <Button variant="ghost" size="xs" disabled={busy}
        onClick={() => apply({ manual: true, arrangement: undefined, reason: undefined })}>{l('改走人工', 'Use manual handoff')}</Button>
    </div>}
    <ScrollArea className="flex-1" key={term} viewportProps={{ 'aria-label': title, role: 'region', size: 6 }}>
      <div className="grid gap-1.5">
        {visible.map(({ a, text }) => <button type="button" key={a.id} disabled={busy} aria-pressed={role.actor === a.id}
          onClick={() => choose(a.id)} className={styles.row}>
          <MemberAvatar actor={a} size={30} />
          <span className={styles.copy}>
            <strong>{a.displayName}</strong>
            <span>{text}</span>
          </span>
          {role.actor === a.id && <Check size={15} />}
        </button>)}
        {!visible.length && <p role="status" className="px-2 py-5 text-muted">
          {error || (term.trim() ? l('没有匹配项，试试其他关键词。', 'No matches. Try another search.') :
            l('当前范围没有可选成员或 Bot。', 'No eligible members or bots.'))}
        </p>}
        {!term && role.field && role.field !== 'owner' && !!d[role.field] &&
          <Button className="justify-self-start" variant="ghost" size="xs" disabled={busy}
            onClick={() => apply({ [role.field!]: undefined })}>{l('沿用现有规则', 'Use defaults')}</Button>}
      </div>
    </ScrollArea>
    <div className={styles.foot}>
      {bot && role.node ? <>
        <Button variant="ghost" size="xs" disabled={!w.agent || busy} onClick={() => show({ kind: 'bot', node: role.node!, ai: true })}>
          <Sparkles />{l('AI 起草 Bot', 'Draft bot with AI')}
        </Button>
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => show({ kind: 'bot', node: role.node!, ai: false })}>
          <Plus />{l('手动新建 Bot', 'Create bot manually')}
        </Button>
      </> : <p>{role.field === 'owner' && d.ownerReason ? d.ownerReason : role.field === 'product' ?
        l('产品确认由本人或获授权的成员完成。', 'Product review requires you or an authorized member.') :
        l('只能选择当前范围内可执行的成员。', 'Only eligible members are listed.')}</p>}
    </div>
  </>
}

function Option({ icon, title, description, selected, click, disabled }: {
  icon: ReactNode; title: string; description: string; selected?: boolean; click: () => void; disabled?: boolean
}) {
  return <button type="button" disabled={disabled} onClick={click} className={`${styles.row} ${styles.flow}`}
    aria-label={title} aria-pressed={selected}>
    {icon}
    <span className={styles.copy}>
      <strong>{title}</strong><span>{description}</span>
    </span>
    {selected && <Check size={15} />}
    {selected === undefined && <ChevronRight size={15} />}
  </button>
}

export function FlowPicker({ w, show, apply, create }: Props & { create: boolean }) {
  const { d, busy, agent } = w
  const all = w.state.workflows.filter(f => f.teamId === w.team.id && f.enabled)
  const choices = d.choices ?? all.map(f => ({ id: f.id, name: f.name, version: digest(f) }))
  const privateNote = l('仅用于当前需求。团队默认流程和 Bot 保持不变。', 'Only for this issue. Team workflows and bots stay unchanged.')
  function generate() {
    w.advance(async () => {
      const arrangement = await createFlow(w.scope, { ...d, phase: 'flows', rejected: true }, d.botEngine || 'codex')
      show({ kind: 'main' })
      return { ...d, phase: 'flows', reason: privateNote, arrangement, manual: false, diff: undefined }
    })
  }
  return <>
    <PaneHeader show={show} title={create ? l('新建流程', 'New workflow') : l('选择交付流程', 'Choose workflow')} />
    <ScrollArea className="flex-1" viewportProps={{ size: 6 }}>
      <div className="grid gap-1 px-1">
        {create ? <>
          <p className="py-2 text-muted">{privateNote}</p>
          <Option icon={<Sparkles size={16} />} title={l('AI 起草流程', 'Draft workflow with AI')} click={generate}
            description={l('根据已确认的规则编排任务，复用可用成员和 Bot，补齐缺少的角色。',
              'Plan tasks from confirmed rules, reuse available members and bots, and draft missing roles.')} disabled={!agent || busy} />
          <Option icon={<Plus size={16} />} title={l('手动新建', 'Create manually')} click={() => show({ kind: 'add' })}
            description={l('从空白流程添加任务，自行决定顺序和执行者。', 'Start empty and choose tasks, order and participants.')} disabled={busy} />
          <div className="mt-3 flex flex-wrap items-center gap-2 ps-3 text-xs text-muted">
            <span>{l('专用 Bot 引擎', 'Private bot engine')}</span>
            <OptionSelect aria-label={l('专用 Bot 引擎', 'Private bot engine')} value={d.botEngine || 'codex'}
              options={(Object.keys(BOT_ENGINE_LABELS) as BotEngine[]).filter(isolatedEngine)
                .map(value => ({ value, label: BOT_ENGINE_LABELS[value] }))}
              className="w-40" disabled={busy} onChange={v => w.patch({ botEngine: v as BotEngine })} />
          </div>
        </> : <>
          {choices.map(f => {
            const live = all.find(flow => flow.id === f.id)
            const selected = d.arrangement?.flow.id === f.id
            return <Option key={f.id} icon={<GitPullRequest size={16} />} title={f.name} selected={selected}
              description={live?.nodes.filter(n => n.data.kind !== 'trigger').map(n => n.data.title).join(' · ') || ''}
              disabled={busy} click={() => {
                if (!live || digest(live) !== f.version) w.setError(readableError(stale()))
                else if (selected) show({ kind: 'main' })
                else apply({ arrangement: existing(live), manual: false, reason: undefined })
              }} />
          })}
          {!choices.length && <p className="px-3 py-2 text-muted">{l('暂无可用的团队流程。', 'No team workflow is available.')}</p>}
          <Option icon={<UserRound size={16} />} title={l('人工处理', 'Manual handoff')} disabled={busy}
            selected={!!d.manual} description={l('仅交给负责人，不启动 Bot', 'Assign to the owner without running bots')}
            click={() => apply({ manual: true, arrangement: undefined, reason: undefined })} />
          {!!d.unavailable?.length && <details className="px-3 pt-2 text-xs text-muted">
            <summary className="cursor-pointer">{l('不可用的流程', 'Unavailable workflows')}</summary>
            {d.unavailable.map((v, i) => <p className="mt-2" key={i}>{v}</p>)}
          </details>}
        </>}
      </div>
    </ScrollArea>
    <div className={styles.foot}>
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => show({ kind: create ? 'flows' : 'new' })}>
        {create ? <><Workflow />{l('查看已有流程', 'View existing workflows')}</> :
          <><Plus />{l('新建专用流程', 'New private workflow')}</>}
      </Button>
    </div>
  </>
}
