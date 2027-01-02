'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Check, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { consultEngineLabel } from '@/lib/consult/labels'
import { t } from '@/lib/i18n'
import { catalog, slots } from '@/lib/orchestration/catalog'
import { assignBot, draftBot, manualWorkflow, workflowProblem, workflowTasks } from '@/lib/kickoff/builder'
import type { BotIdea, BuilderTask, TaskRole } from '@/lib/kickoff/builder'
import { label as l, type Arrangement } from '@/lib/kickoff/draft'
import { readableError } from '@/lib/utils'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import type { WizardState } from './use-wizard'
import crew from './crew.module.scss'
import styles from './builder.module.scss'

type Props = {
  w: Pick<WizardState, 'd' | 'scope' | 'action' | 'setError' | 'busy' | 'agent'>
  onSave: (arrangement: Arrangement) => void
  onBack: () => void
  footer?: HTMLElement | null
}

function Actions({ w, footer, onBack, onSave, save, bot, disabled }: Props & {
  save: () => Arrangement; bot?: boolean; disabled: boolean
}) {
  const content = <>
    <p>{bot ? l('仅用于这条需求，开工前保留为草稿。', 'A private draft for this requirement until kickoff.') :
      l('只保存本次流程，不改变团队默认。', 'Team defaults will stay unchanged.')}</p>
    <Button type="button" variant="secondary" className={crew.subtle} disabled={w.busy} onClick={onBack}>
      <ArrowLeft />{l('返回', 'Back')}
    </Button>
    <Button type="button" className={crew.primary} disabled={w.busy || disabled} onClick={() => {
      try { onSave(save()) } catch (error) { w.setError(readableError(error)) }
    }}>{bot ? l('填入此角色', 'Assign bot') : l('保存草稿', 'Save draft')}<Check /></Button>
  </>
  return footer ? createPortal(content, footer) : <div className={crew.footer}>{content}</div>
}

function taskLabel(role: BuilderTask['role']) {
  switch (role) {
    case 'review': return l('确认验收结果', 'Review acceptance')
    case 'custom': return l('自定义任务', 'Custom task')
    case 'coder': return l('研发实现', 'Implementation')
    case 'tester': return l('独立测试', 'Independent tests')
    default: return t(catalog[role].label)
  }
}
const taskOptions = (['custom', ...slots] as const).map(value => ({ value, label: taskLabel(value) }))
const engines = (['codex', 'claude', 'pi', 'grok', 'custom'] as const).map(value => ({
  value, label: value === 'codex' ? 'Codex' : consultEngineLabel(value),
}))
const task = (role: TaskRole): BuilderTask => ({ id: 'task-' + crypto.randomUUID(), title: taskLabel(role), role })

export function WorkflowBuilder(props: Props & { initial?: Arrangement }) {
  const { w, initial } = props
  const [source] = useState(() => {
    if (!initial) return { serial: true, tasks: [] as BuilderTask[] }
    try { return workflowTasks(w.d, initial) }
    catch (e) { return { serial: false, tasks: [], error: readableError(e) } }
  })
  const [tasks, update] = useState<BuilderTask[]>(source.tasks)
  const [name, setName] = useState(initial?.flow.name ?? w.d.title.slice(0, 80))
  const [role, setRole] = useState<TaskRole>(w.d.targets.length ? 'coder' : 'custom')
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const multi = w.d.targets.length > 1
  const problem = ('error' in source && source.error) || workflowProblem(name, tasks, multi)
  const addTests = role === 'coder' && !tasks.some(t => t.role === 'tester')
  const addContract = multi && role === 'coder' && !tasks.some(t => t.role === 'contract')
  const limit = tasks.length + Number(addTests) + Number(addContract) >= 16
  function add() {
    const selected = task(role)
    const next = [...tasks]
    if (addContract) next.push(task('contract'))
    next.push(selected)
    if (addTests) next.push(task('tester'))
    update(next)
    requestAnimationFrame(() => inputs.current.get(selected.id)?.select())
  }
  function move(i: number, offset: number) {
    const next = [...tasks]
    const [row] = next.splice(i, 1)
    next.splice(i + offset, 0, row)
    update(next)
  }
  return <>
    <ScrollArea className="flex-1" viewportProps={{ size: 4 }}>
      <div className={styles.content}>
        <h3>{initial ? l('编辑流程', 'Edit workflow') : l('手动新建流程', 'Create workflow manually')}</h3>
        <label className={styles.field}>{l('流程名称', 'Workflow name')}
          <Input value={name} maxLength={80} onChange={e => setName(e.target.value)} />
        </label>
        {source.serial ? <div className={styles.add}>
          <OptionSelect options={taskOptions} label={l('任务类型', 'Task type')} value={role}
            onChange={value => setRole(value as TaskRole)} />
          <Button type="button" variant="secondary" onClick={add} disabled={limit || w.busy}>
            <Plus />{l('添加任务', 'Add task')}
          </Button>
        </div> : <p className="text-muted">{l('保留原有分支和审核设置，可修改任务名称。', 'Rename tasks while preserving branches and reviews.')}</p>}
        <ol className={styles.tasks}>
          {tasks.map(({ id, role, title }, i) => {
            const number = String(i + 1).padStart(2, '0')
            return <li key={id}>
              <span>{number}</span>
              <Tip content={taskLabel(role)}><Input aria-label={l('任务', 'Task') + ' ' + number + ' · ' + taskLabel(role)}
                value={title} maxLength={80}
                ref={input => { if (input) inputs.current.set(id, input); else inputs.current.delete(id) }}
                onChange={e => update(tasks.map(t => t.id === id ? { ...t, title: e.target.value } : t))} /></Tip>
              {source.serial && <>
                <Button type="button" variant="ghost" size="icon-xs" tooltip={l('上移任务', 'Move up') + ' ' + number}
                  disabled={!i || w.busy} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon-xs" tooltip={l('下移任务', 'Move down') + ' ' + number}
                  disabled={i === tasks.length - 1 || w.busy} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon-xs" tooltip={l('删除任务', 'Remove task') + ' ' + number}
                  disabled={w.busy} onClick={() => update(tasks.filter(t => t.id !== id))}><Trash2 /></Button>
              </>}
            </li>
          })}
        </ol>
        {problem && <p role="status" className={tasks.length ? 'text-danger-soft-foreground' : 'text-muted'}>{problem}</p>}
      </div>
    </ScrollArea>
    <Actions {...props} disabled={!!problem} save={() => manualWorkflow(w.d, name, tasks, initial)} />
  </>
}

export function BotBuilder(props: Props & { arrangement: Arrangement; nodeId: string; ai?: boolean }) {
  const { w, arrangement, nodeId, ai } = props
  const node = arrangement.flow.nodes.find(n => n.id === nodeId)
  const [idea, setIdea] = useState<BotIdea>({ name: '', engine: w.d.botEngine || 'codex', instructions: '' })
  const requested = useRef(false)
  const generate = () => void w.action(async check => {
    const next = await draftBot(w.scope, w.d, arrangement, nodeId, idea.engine)
    check()
    setIdea(next)
  })
  useEffect(() => {
    if (!ai || requested.current) return
    requested.current = true
    generate()
  }, [ai, generate])
  return <>
    <ScrollArea className="flex-1" viewportProps={{ size: 4 }}>
      <div className={styles.content}>
        <div className="flex items-center justify-between gap-1">
          <h3>{ai ? l('AI 起草 Bot', 'Draft bot with AI') : l('手动新建 Bot', 'Create bot manually')}</h3>
          {ai && <Button type="button" variant="ghost" size="xs" disabled={!w.agent || w.busy} onClick={generate}>
            <Sparkles />{w.busy ? l('起草中…', 'Drafting…') : l('重新起草', 'Redraft')}
          </Button>}
        </div>
        <div className={styles.target}>
          <BotCharacterAvatar seed={{ role: node?.data.botRole, name: idea.name || node?.data.title }} size={26} />
          <span>{l('用于「', 'For “')}{node?.data.title}{l('」', '”')}</span>
        </div>
        <div className={styles.identity}>
          <label className={styles.field}>{l('Bot 名称', 'Bot name')}
            <Input value={idea.name} maxLength={64} disabled={w.busy} placeholder={l('例如，Webhook 回归 Bot', 'E.g. Webhook regression bot')}
              onChange={e => setIdea({ ...idea, name: e.target.value })} />
          </label>
          <div className={styles.field}>{l('执行引擎', 'Engine')}
            <OptionSelect label={l('执行引擎', 'Engine')} disabled={w.busy} options={engines} value={idea.engine}
              onChange={engine => setIdea({ ...idea, engine: engine as BotIdea['engine'] })} />
          </div>
        </div>
        <label className={styles.field}>{l('任务说明', 'Instructions')}
          <Textarea aria-label={l('任务说明', 'Instructions')} value={idea.instructions} disabled={w.busy} maxLength={1800} rows={4}
            placeholder={l('描述这个 Bot 负责的工作', 'Describe the work this bot will do')}
            onChange={e => setIdea({ ...idea, instructions: e.target.value })} />
        </label>
      </div>
    </ScrollArea>
    <Actions {...props} bot disabled={!idea.name.trim() || !idea.instructions.trim()}
      save={() => assignBot(w.d, arrangement, nodeId, idea)} />
  </>
}
