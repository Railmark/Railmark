'use client'
import dynamic from 'next/dynamic'
import { Pencil, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { changeTask, preview } from '@/lib/kickoff/controller'
import { label as l } from '@/lib/kickoff/draft'
import { saveDraft } from '@/lib/kickoff/storage'
import { previewSteps } from '../collab/flow-preview-steps'
import type { WizardState } from './use-wizard'
import type { Plan } from './crew-summary'
import styles from './crew.module.scss'

const Canvas = dynamic(() => import('../collab/flow-preview-canvas'), { ssr: false })

function Task({ w, plan, index, step }: {
  w: WizardState; plan: Plan; index: number; step: ReturnType<typeof previewSteps>['steps'][number]
}) {
  const { d, busy } = w
  const [instruction, setInstruction] = useState<string>()
  const { stages } = plan
  const stage = stages[index]
  const id = stage.id
  const node = d.arrangement?.flow.nodes.find(n => n.id === id && n.data.kind === 'bot')
  const editable = d.phase === 'preview' && node && !d.request && !!w.agent
  const targets = stages.filter(s => !s.wave || s.wave !== stage.wave)
  const next = targets.find(s => stages.indexOf(s) > index)
  const pass = next && (next.wave ? targets.filter(s => s.wave === next.wave) : [next]).map(s => s.title).join('、')
  const back = stage.rejectTo && stages.find(s => s.id === stage.rejectTo)?.title
  const inputs = stages.filter(s => s.id && stage.inputs?.includes(s.id)).map(s => s.title)
  const actor = plan.actors.find(a => a.id === stage.actorId)
  const task = step.policy?.requirements || node?.data.subtitle || actor?.botPrompt ||
    (stage.slot === 'freeze' && d.acceptance)
  const diff = d.diff && d.diff.name === stage.title && id && d.arrangement?.edits[id] === d.diff.after ? d.diff : undefined

  function revise() {
    if (!instruction || !node || !id) return
    void w.action(async check => {
      const arrangement = await changeTask(w.scope, d, id, instruction)
      check()
      const change = {
        name: node.data.title,
        before: d.arrangement?.edits[id] || node.data.subtitle || task || node.data.title,
        after: arrangement.edits[id],
      }
      const next = { ...d, arrangement, diff: change }
      const compiled = await preview(next, w.workspace)
      check()
      const saved = await saveDraft(w.scope, { ...next, proposalHash: compiled.signature })
      check()
      w.setPlan(compiled)
      setInstruction(undefined)
      return saved
    })
  }

  return <div className={styles.task}>
    <div className="flex items-center gap-2">
      <strong>{stage.title}</strong><span className="text-muted">{actor?.displayName}</span>
      {editable && <Button size="xs" variant="ghost" className={styles.adjust} disabled={busy}
        onClick={() => setInstruction(instruction === undefined ? '' : undefined)}>
        {instruction === undefined ? <><Pencil />{l('调整任务', 'Edit task')}</> : <><X />{l('取消', 'Cancel')}</>}
      </Button>}
    </div>
    {editable && instruction !== undefined &&
      <div className="flex flex-wrap items-center gap-1.5">
        <Input autoFocus className="min-w-32 flex-1 rounded-full bg-surface" value={instruction}
          disabled={busy} onChange={e => setInstruction(e.target.value)}
          aria-label={l('调整说明', 'Adjustment')} placeholder={l('只调整当前任务', 'Change only this task')} />
        <Button type="button" className={styles.primary} size="xs" disabled={busy || !instruction.trim()} onClick={revise}>
          <Sparkles />{l('仅调整该节点', 'Adjust this node')}
        </Button>
      </div>}
    <p className="text-muted">
      {[
        step.approval,
        l('通过 → ', 'Pass → ') + (pass || l('完成', 'Complete')),
        step.next,
        back && l('退回 → ', 'Return → ') + back,
        step.policy?.review && l('独立评审', 'Independent review'),
        step.policy?.questions && l('结构化提问', 'Structured questions'),
        step.policy?.outputName && l('产物 ', 'Output ') + step.policy.outputName,
        inputs.length > 0 && l('上游产物 ', 'Inputs ') + inputs.join('、'),
        step.consult && l('可咨询 ', 'Consult ') + step.consult,
      ].filter(Boolean).join(' · ')}
    </p>
    {diff && <div role="status">
      <del className="bg-(--diff-delete-bg)">{diff.before}</del> → <ins className="bg-(--diff-insert-bg)">{diff.after}</ins>
    </div>}
    {task && <p className="whitespace-pre-wrap">{task}</p>}
  </div>
}

export function ReviewPlan({ w, plan, state }: { w: WizardState; plan: Plan; state: string }) {
  const steps = previewSteps(plan.stages, plan.workflowSnapshot, plan.actors, state).steps
  return <Canvas fill stages={plan.stages} members={plan.actors} steps={steps}
    detail={index => <Task w={w} plan={plan} index={index} step={steps[index]} />} />
}

export function Manual({ w }: { w: WizardState }) {
  const { d, humans } = w
  return <ScrollArea className="flex-1" viewportProps={{ size: 6 }}>
    <article className="space-y-4 px-1.5 py-2">
      <h3>{l('人工处理', 'Manual handoff')}</h3>
      <p>{l('负责人', 'Owner')} · {humans.find(h => h.id === d.owner)?.displayName || l('待选择', 'Unassigned')}</p>
      <p>{l('确认后只交给负责人，不启动 Bot。', 'Confirmation assigns the issue to its owner. No bots will run.')}</p>
      <h3>{l('验收条件', 'Acceptance criteria')}</h3>
      <p className="whitespace-pre-wrap text-muted">{d.acceptance}</p>
    </article>
  </ScrollArea>
}
