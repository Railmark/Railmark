'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { previewSteps } from '../collab/flow-preview-steps'
import { label as l, type Draft } from '@/lib/kickoff/draft'
import type { Preview } from '@/lib/kickoff/controller'
import { roster } from '@/lib/kickoff/requirement'

const Canvas = dynamic(() => import('../collab/flow-preview-canvas'), { ssr: false })

export function ReviewPlan({
  draft: d,
  review,
  disabled,
  revise,
}: {
  draft: Draft
  review: Preview
  disabled: boolean
  revise: (node: string, instruction: string) => void
}) {
  const [node, setNode] = useState('')
  const [text, setText] = useState('')
  const { plan, mode, req } = review
  const { humans, cloud } = roster(d)
  const flow = d.arrangement
  const tasks = flow?.flow.nodes.filter((n) => n.data.kind === 'bot' && plan?.stages.some((s) => s.id === n.id))
  const selected = tasks?.find((n) => n.id === node)
  return (
    <div className="space-y-3 text-sm wrap-anywhere">
      <h3 className="font-medium">{req.title}</h3>
      <p className="whitespace-pre-wrap">{req.acceptance}</p>
      <p>
        {l('负责人', 'Owner')} · {humans.find((a) => a.id === d.owner)?.displayName}
      </p>
      {!!d.product && (
        <p>
          {l('产品确认人', 'Product reviewer')} · {humans.find((a) => a.id === d.product)?.displayName}
        </p>
      )}
      {!!d.engineer && (
        <p>
          {l('研发接收人', 'Engineering contact')} · {humans.find((a) => a.id === d.engineer)?.displayName}
        </p>
      )}
      {d.targets.length ? (
        d.targets.map((p, i) => (
          <p key={i}>
            {p.name} · {p.group} · <code>{p.branch}</code>
          </p>
        ))
      ) : (
        <p>{l('无目标仓库', 'No target repository')}</p>
      )}
      {plan && flow ? (
        <>
          <p>
            {flow.flow.name} ·{' '}
            {cloud && !flow.source ? l('专用 Bot 草稿', 'Draft bots') : l('本次将创建的专用 Bot', 'Private bots to create')} ·{' '}
            {flow.bots.length}
          </p>
          {flow.bots.map((b) => (
            <details key={b.id}>
              <summary>
                {b.displayName} · {b.botEngine}
              </summary>
              <p>{b.botPrompt}</p>
            </details>
          ))}
          <Canvas
            stages={plan.stages}
            members={plan.actors}
            steps={previewSteps(plan.stages, plan.workflowSnapshot, plan.actors, req.state).steps}
          />
          <ol className="list-decimal space-y-1 ps-5">
            {plan.stages.map((s) => (
              <li key={s.id}>
                {s.title} · {plan.actors.find((a) => a.id === s.actorId)?.displayName}
                {s.approverId && (
                  <>
                    {' '}
                    · {l('审批', 'Approval')} {plan.actors.find((a) => a.id === s.approverId)?.displayName}
                  </>
                )}
                {s.rejectTo && (
                  <>
                    {' '}
                    · {l('退回', 'Return to')} {plan.stages.find((x) => x.id === s.rejectTo)?.title}
                  </>
                )}
                {s.nodePolicy?.requirements && <p>{s.nodePolicy.requirements}</p>}
              </li>
            ))}
          </ol>
          {!!tasks?.length && !d.request && (
            <>
              <select
                aria-label={l('指定节点', 'Choose node')}
                className="w-full rounded-lg border bg-surface p-2"
                disabled={disabled}
                value={node}
                onChange={(e) => {
                  setNode(e.target.value)
                  setText('')
                }}
              >
                <option value="">{l('选择要调整的任务', 'Select a task to adjust')}</option>
                {tasks.map((n) => (
                  <option value={n.id} key={n.id}>
                    {n.data.title}
                  </option>
                ))}
              </select>
              {selected && (
                <div className="space-y-2">
                  <Input
                    value={text}
                    disabled={disabled}
                    onChange={(e) => setText(e.target.value)}
                    aria-label={l('调整说明', 'Adjustment')}
                    placeholder={l('描述只对该节点的调整', 'Describe the change to this task')}
                  />
                  <Button type="button" size="sm" disabled={disabled || !text.trim()} onClick={() => revise(node, text)}>
                    {l('仅调整该节点', 'Adjust this node')}
                  </Button>
                </div>
              )}
              {d.diff && (
                <p>
                  {d.diff.name} · <del>{d.diff.before}</del> → <ins>{d.diff.after}</ins>
                </p>
              )}
            </>
          )}
        </>
      ) : (
        <p>
          {l('人工任务', 'Manual task')} · {req.title}
        </p>
      )}
      <p className="font-medium">
        {cloud && flow && !flow.source
          ? l('仅预览，当前团队未授权专用流程执行。', 'Preview only. This team does not allow private workflows.')
          : mode === 'manual'
            ? l('确认后由负责人接手，不启动 Bot。', 'Assign to the owner without starting a bot.')
            : mode === 'waiting'
              ? l('首步等待人工确认，不立即执行 Bot。', 'First step requires human confirmation.')
              : l('确认后立即请求启动首个 Bot。', 'Confirmation will request the first bot run.')}
      </p>
    </div>
  )
}
