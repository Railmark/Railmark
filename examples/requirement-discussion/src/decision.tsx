import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Check,
  Clock3,
  MessageSquareQuote,
  Undo2,
  UserRoundCheck,
} from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Modal, Person, Body } from './common'
import { label, status, type Item, type Decision, type Entry } from './model'

export function Source({ record, entries, locate }: { record: Decision; entries: Entry[]; locate: (i: number) => void }) {
  return record.sources.length ? (
    <details className="reference">
      <summary className="row">
        <MessageSquareQuote size={14} />
        引用评论 · {record.sources.length}
        <ChevronDown size={14} />
      </summary>
      {record.sources.map((i) => {
        const c = entries.find((x) => x.id === i)!
        return (
          <button key={i} onClick={() => locate(i)}>
            <b>{label(c.author)}</b>　<Body entry={c} />
            <ArrowUpRight size={13} />
          </button>
        )
      })}
    </details>
  ) : null
}

export function Convert({
  item,
  form,
  close,
  entries,
  set,
  submit,
}: {
  item: Item
  form: Decision
  close: () => void
  entries: Entry[]
  set: (d: Decision) => void
  submit: () => void
}) {
  const e = entries.find((x) => x.id === form.sources[0])!
  const show = entries.filter((x) => (x.parent || x.id) === (e.parent || e.id))
  const canSend = !!(form.question.trim() && form.scope.trim() && form.sources.length)
  return (
    <Modal
      title="转为待确认事项"
      kind="prepare-modal"
      close={close}
      foot={
        <>
          <Button variant="ghost" onClick={close}>
            取消
          </Button>
          <Button disabled={!canSend} onClick={submit}>
            提交给产品确认
            <ArrowRight size={15} />
          </Button>
        </>
      }
    >
      <div className="context-line row">
        <span>RM-{item.id}</span>
        <span>{item.title}</span>
      </div>
      <div className="row recipient">
        <span className="row">
          <small>研发</small>
          <Person id={item.dev} />
        </span>
        <ArrowRight size={14} />
        <span className="row">
          <small>产品确认人</small>
          <Person id={item.pm} />
        </span>
      </div>
      <fieldset className="source-list">
        <legend>
          引用的评论 <small>{form.sources.length} 条</small>
        </legend>
        {show.map((c) => (
          <label key={c.id}>
            <input
              type="checkbox"
              disabled={c.id === e.id}
              checked={form.sources.includes(c.id)}
              onChange={(ev) =>
                set({
                  ...form,
                  sources: ev.target.checked ? [...form.sources, c.id] : form.sources.filter((x) => x !== c.id),
                })
              }
            />
            <span>
              <b>{label(c.author)}</b>　<Body entry={c} />
            </span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        待确认问题
        <textarea
          rows={2}
          placeholder="需要产品决定什么？"
          value={form.question}
          onChange={(e) => set({ ...form, question: e.target.value })}
        />
      </label>
      <label className="field">
        适用范围
        <input
          placeholder="说明本次决定适用的对象"
          value={form.scope}
          onChange={(e) => set({ ...form, scope: e.target.value })}
        />
      </label>
      <label className="field">
        研发建议（选填）
        <textarea rows={2} value={form.idea} onChange={(e) => set({ ...form, idea: e.target.value })} />
      </label>
      <p className="muted">本地演示将生成第 {form.rev} 版交接，保留原评论。</p>
    </Modal>
  )
}

export function Timeline({
  rounds,
  viewed,
  select,
}: {
  rounds: Decision[]
  viewed: Decision
  select: (r: Decision) => void
}) {
  const last = rounds.at(-1)!
  const rows = rounds.slice(-4)
  if (!rows.includes(viewed)) rows[0] = viewed
  return (
    <div className="steps" aria-label="交接时间线">
      {rows.map((r) => {
        const Icon = r.state === 'returned' ? Undo2 : r.state === 'pending' ? Clock3 : Check
        return (
          <button
            className={'step ' + r.state}
            aria-label={'查看交接第 ' + r.rev + ' 版'}
            key={r.rev}
            aria-pressed={r.rev === viewed.rev}
            aria-current={r.rev === last.rev ? 'step' : undefined}
            onClick={() => select(r)}
          >
            <span>
              <Icon size={14} />
            </span>
            <strong>第 {r.rev} 版</strong>
            <small>{status[r.state]}</small>
          </button>
        )
      })}
      <div className={'step receipt ' + (last.state === 'done' ? 'done' : '')}>
        <span>
          <UserRoundCheck size={14} />
        </span>
        <strong>研发接收</strong>
        <small>{last.state === 'done' ? '已继续' : last.state === 'signed' ? '待接收' : '未开始'}</small>
      </div>
    </div>
  )
}
