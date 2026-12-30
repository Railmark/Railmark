import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { readableError } from '@/lib/utils'
import { label as l, confirmDraft, type Draft } from '@/lib/kickoff/draft'
import { digest, existing } from '@/lib/kickoff/arrangement'
import { saveDraft } from '@/lib/kickoff/storage'
import { stale } from '@/lib/kickoff/requirement'
import type { WizardState } from './use-wizard'
import { preview, recommendFlow, recommendOwner, changeTask, createFlow } from '@/lib/kickoff/controller'
import { Evidence } from './evidence'
import { ReviewPlan } from './preview'

export function KickoffSteps({
  d,
  set,
  plan,
  setPlan,
  scope,
  issue,
  workspace,
  busy,
  setError,
  agent,
  humans,
  state,
  team,
  squad,
  reconcile,
  hasOwner,
  patch,
  action,
  advance,
  clarify,
  review,
  confirm,
}: WizardState) {
  if (!agent) return null
  return (
    <fieldset disabled={busy} className="space-y-3">
      {d.phase === 'clarify' && (
        <>
          <p>
            {l('原始需求', 'Original request')} · {agent.provider} · v{d.version}
          </p>
          <Textarea
            aria-label={l('原始需求', 'Original request')}
            value={d.original}
            readOnly={!!d.clarified || !!issue}
            placeholder={l('例如，批量导入失败后可以重试', 'Example: Retry failed imports')}
            onChange={(e) => patch({ original: e.target.value })}
          />
          <Evidence draft={d} update={set} disabled={busy || d.confirmed} />
          {d.answers.map((a, i) => (
            <div key={i}>
              <p>{a.question}</p>
              <p>
                {l('已确认', 'Confirmed')} · {a.answer}
              </p>
            </div>
          ))}
          {d.assumption && (
            <p>
              {l('推断，待核实', 'Unverified assumption')} · {d.assumption}
            </p>
          )}
          {d.question && (
            <p>
              {l('待确认', 'Pending')} · {d.question}
            </p>
          )}
          {d.version > 0 && !d.confirmed && (
            <Textarea
              aria-label={l('补充回答', 'Answer')}
              value={d.input || ''}
              placeholder={l('回答问题或补充要求', 'Answer or add details')}
              onChange={(e) => patch({ input: e.target.value })}
            />
          )}
          {!d.confirmed && (
            <Button
              type="button"
              size="sm"
              disabled={!d.original.trim() || (!!d.question && !d.input?.trim())}
              onClick={clarify}
            >
              {d.version ? l('继续澄清', 'Continue clarifying') : l('开始澄清', 'Clarify')}
            </Button>
          )}
          {d.clarified && (
            <>
              <label>
                {l('标题', 'Title')}
                <Input value={d.title} readOnly={d.confirmed} onChange={(e) => patch({ title: e.target.value })} />
              </label>
              <label>
                {l('验收条件', 'Acceptance criteria')}
                <Textarea value={d.acceptance} readOnly={d.confirmed} onChange={(e) => patch({ acceptance: e.target.value })} />
              </label>
              {!d.confirmed && !d.question && !d.input?.trim() && !!d.acceptance.trim() && (
                <Button type="button" size="sm" onClick={() => advance(() => confirmDraft(d))}>
                  {l('确认需求', 'Confirm issue')}
                </Button>
              )}
              {d.confirmed && (
                <>
                  <Button type="button" size="sm" variant="ghost" onClick={() => patch({ confirmed: false })}>
                    {l('补充说明', 'Add details')}
                  </Button>
                  <Button type="button" onClick={() => advance(() => recommendOwner(scope, d))}>
                    {l('下一步', 'Next')}
                  </Button>
                </>
              )}
            </>
          )}
        </>
      )}
      {d.phase === 'people' && (
        <>
          <h3>{l('负责人', 'Owner')}</h3>
          <p>{d.reason}</p>
          <select
            aria-label={l('负责人', 'Owner')}
            value={d.owner || ''}
            className="w-full rounded-lg border bg-surface p-2"
            onChange={(e) => patch({ owner: Number(e.target.value), reason: l('已手动选择', 'Selected manually') })}
          >
            <option value="">{l('选择成员', 'Choose member')}</option>
            {humans
              .filter((h) => !squad || squad.actorIds.includes(h.id) || h.id === d.owner)
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.displayName}
                </option>
              ))}
          </select>
          {(['product', 'engineer'] as const).map((role) => (
            <label key={role} className="block">
              {role === 'product' ? l('产品确认人', 'Product reviewer') : l('研发接收人', 'Engineering contact')}
              <select
                className="ms-2 rounded-lg border bg-surface p-2"
                value={d[role] || ''}
                onChange={(e) => patch({ [role]: Number(e.target.value) || undefined })}
              >
                <option value="">{l('沿用现有规则', 'Use existing rules')}</option>
                {humans.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.displayName}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <Button type="button" disabled={!hasOwner} onClick={() => advance(() => recommendFlow(scope, d, workspace))}>
            {l('下一步', 'Next')}
          </Button>
        </>
      )}
      {d.phase === 'flows' && (
        <>
          <h3>{l('已有交付流程', 'Existing workflows')}</h3>
          <p>{d.reason}</p>
          {d.choices?.map((f) => (
            <Button
              type="button"
              key={f.id}
              size="sm"
              variant={f.id === d.recommended ? 'default' : 'outline'}
              onClick={() => {
                const flow = state.workflows.find((w) => w.id === f.id)
                if (!flow || digest(flow) !== f.version) {
                  setError(readableError(stale()))
                  return
                }
                review(existing(flow))
              }}
            >
              {l('采用', 'Use')} · {f.name}
            </Button>
          ))}
          {!!d.unavailable?.length && (
            <details>
              <summary>{l('不可用的流程', 'Unavailable workflows')}</summary>
              {d.unavailable.map((v, i) => (
                <p key={i}>{v}</p>
              ))}
            </details>
          )}
          {!d.rejected ? (
            <Button type="button" size="sm" variant="outline" onClick={() => patch({ rejected: true })}>
              {l('都不合适', 'None fit')}
            </Button>
          ) : (
            <div className="space-y-1">
              <select
                className="rounded-lg border bg-surface p-2"
                aria-label={l('专用 Bot 引擎', 'Private bot engine')}
                value={d.botEngine || 'codex'}
                onChange={(e) => patch({ botEngine: e.target.value as Draft['botEngine'] })}
              >
                <option value="codex">Codex</option>
                <option value="claude">Claude Code</option>
                <option value="pi">Pi</option>
                <option value="custom">OpenAI compatible</option>
                <option value="grok">Grok</option>
              </select>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  void action(async (check) => {
                    const a = await createFlow(scope, d, d.botEngine || 'codex')
                    check()
                    const next = { ...d, arrangement: a, phase: 'preview' as const, manual: false }
                    const p = await preview(next, workspace)
                    check()
                    const saved = await saveDraft(scope, { ...next, proposalHash: p.signature })
                    setPlan(p)
                    return saved
                  })
                }
              >
                {l('让 AI 新建流程', 'Create with AI')}
              </Button>
            </div>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => review()}>
            {l('人工开工预览', 'Preview manual handoff')}
          </Button>
        </>
      )}
      {d.phase === 'preview' &&
        (d.intent ? (
          <Button type="button" onClick={reconcile}>
            {l('核对原请求', 'Check original request')}
          </Button>
        ) : plan ? (
          <>
            <ReviewPlan
              draft={d}
              review={plan}
              disabled={busy}
              revise={(node, text) =>
                void action(async (check) => {
                  const a = await changeTask(scope, d, node, text)
                  const task = a.flow.nodes.find((n) => n.id === node)!
                  const next = {
                    ...d,
                    arrangement: a,
                    diff: {
                      name: task.data.title,
                      before: d.arrangement?.edits[node] || task.data.subtitle || task.data.title,
                      after: a.edits[node],
                    },
                  }
                  check()
                  const p = await preview(next, workspace)
                  check()
                  const saved = await saveDraft(scope, { ...next, proposalHash: p.signature })
                  setPlan(p)
                  return saved
                })
              }
            />
            {team.source === 'cloud' && d.arrangement && !d.arrangement.source ? (
              <>
                <p>
                  {l(
                    '云端暂不能运行需求专用流程。可保存草稿、返回选择已有流程，或改走人工。',
                    'Private workflows cannot run in this cloud team. Save this draft, go back to an existing workflow or use manual handoff.',
                  )}
                </p>
                <Button type="button" onClick={() => review()}>
                  {l('人工开工预览', 'Preview manual handoff')}
                </Button>
              </>
            ) : (
              <Button type="button" onClick={confirm}>
                {plan.mode === 'coder'
                  ? l('开工并启动实现 Bot', 'Start and run implementation bot')
                  : l('确认开工', 'Confirm kickoff')}
              </Button>
            )}
          </>
        ) : (
          <Button type="button" onClick={() => review(d.arrangement)}>
            {l('重新核对方案', 'Review plan again')}
          </Button>
        ))}
    </fieldset>
  )
}
