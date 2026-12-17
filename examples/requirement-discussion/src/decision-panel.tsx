import { useState } from 'react'
import { ArrowRight, ChevronDown, CheckCircle2, Clock3, History } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Modal } from './common'
import { user, label, type Item, type Decision, type Entry } from './model'

import { Source } from './decision'

type DecisionProps = {
  item: Item
  who: number
  entries: Entry[]
  rounds: Decision[]
  viewed: Decision
  view: (r: Decision) => void
  locate: (id: number) => void
  switchTo: (id: number) => void
  answer: string
  edit: (v: string) => void
  save: () => void
  sign: () => void
  resume: () => void
  returnForEdit: (v: string) => void
  redo: () => void
}
export function DecisionPanel({
  item,
  who,
  entries,
  rounds,
  viewed: r,
  view,
  locate,
  switchTo,
  answer,
  edit,
  save,
  sign,
  resume,
  returnForEdit,
  redo,
}: DecisionProps) {
  const [verify, set] = useState(false),
    [reason, setReason] = useState<string>()
  const latest = rounds.at(-1)!,
    past = latest !== r,
    pm = who === item.pm,
    dev = who === item.dev
  const accepted = r.state === 'signed' || r.state === 'done'
  const go = () => switchTo(r.state === 'pending' ? item.pm : item.dev)
  const id = r.state === 'pending' ? item.pm : item.dev
  const canAct = r.state === 'pending' ? pm : dev
  const state =
    r.state === 'returned'
      ? '待研发补充'
      : r.state === 'pending'
        ? pm
          ? '待我确认'
          : '待产品确认'
        : r.state === 'signed'
          ? '已确认，待研发继续'
          : '已确认 · 研发已接收'
  const cap = past ? '第 ' + r.rev + ' 版 · 历史只读' : state
  return (
    <div className={'decision ' + (past ? 'past' : accepted ? 'valid' : 'waiting')} id="decision" tabIndex={-1}>
      <div className="row decision-heading">
        <strong>
          {past ? <History size={16} /> : accepted ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
          {cap}
        </strong>
        {past ? (
          <button className="link push" onClick={() => view(latest)}>
            回到第 {latest.rev} 版<ArrowRight size={13} />
          </button>
        ) : r.state === 'done' ? (
          <small className="push">
            产品 · {label(item.pm)}　{r.signed}
          </small>
        ) : (
          <small className="push">
            {user(id).role} · {label(id)}
          </small>
        )}
      </div>
      {(r.state !== 'done' || past) && <p className="q">{r.question}</p>}
      {accepted ? (
        <>
          <div className="answer">
            <b>{r.scope}</b>
            <span>{r.answer}</span>
          </div>
          <details className="reference">
            <summary className="row">
              查看签署记录
              <ChevronDown size={13} />
            </summary>
            <p>{r.question}</p>
            <p>
              交接第 {r.rev} 版 · 问题修订 {r.sources.length ? r.questionRevision || 1 : r.rev}
            </p>
            <p>
              {label(item.pm)} 于 {r.signed} 正式确认
              {r.received ? '，' + label(item.dev) + ' 于 ' + r.received + ' 继续研发' : ''}。
            </p>
          </details>
        </>
      ) : (
        <>
          <p className="muted">适用范围　{r.scope}</p>
          {r.idea && <p className="muted">研发建议　{r.idea}</p>}
          {r.reason && <p className="notice">退回原因　{r.reason}</p>}
        </>
      )}
      <Source record={r} entries={entries} locate={locate} />
      {!past &&
        r.state !== 'done' &&
        (!canAct ? (
          <div className="next">
            <small>本地演示</small>
            <button onClick={go}>
              切换为{label(id)}处理 <ArrowRight size={14} />
            </button>
          </div>
        ) : r.state === 'signed' ? (
          <div className="next">
            <small>接收后保留本次签署记录</small>
            <Button onClick={resume}>
              继续研发 <ArrowRight size={14} />
            </Button>
          </div>
        ) : r.state === 'returned' ? (
          <div className="next">
            <Button onClick={redo}>补充并重新提交</Button>
          </div>
        ) : (
          <div className="check-form">
            <label className="field">
              <span>
                产品结论 <small>{answer.trim() ? '已填写' : '必答'}</small>
              </span>
              <textarea
                aria-label="产品结论"
                rows={2}
                placeholder="请明确业务规则与例外"
                value={answer}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <div className="row wrap">
              {r.idea && (
                <button className="link" onClick={() => edit(r.idea)}>
                  填入研发建议
                </button>
              )}
              <small className="push">
                {r.draftTime && answer === r.answer ? '已暂存 · ' + r.draftTime : answer ? '本地草稿' : '还有 1 项必答'}
              </small>
            </div>
            <div className="row actions">
              <Button variant="ghost" onClick={() => setReason('')}>
                退回补充
              </Button>
              <Button variant="outline" disabled={!answer.trim() || answer === r.answer} onClick={save}>
                暂存结论
              </Button>
              <Button disabled={!answer.trim()} onClick={() => set(true)}>
                最终确认
              </Button>
            </div>
          </div>
        ))}
      {verify && (
        <Modal
          title="确认这条业务结论？"
          close={() => set(false)}
          foot={
            <>
              <Button variant="ghost" onClick={() => set(false)}>
                返回修改
              </Button>
              <Button
                onClick={() => {
                  set(false)
                  sign()
                }}
              >
                确认并交给研发
              </Button>
            </>
          }
        >
          <p className="muted">
            RM-{item.id} · 交接第 {r.rev} 版 · {r.scope}
          </p>
          <p className="q">{r.question}</p>
          <p className="quote">{answer}</p>
          <p>
            将以{label(item.pm)}的身份确认，交给{label(item.dev)}继续研发。仅在本地演示。
          </p>
        </Modal>
      )}
      {reason !== undefined && (
        <Modal
          title="退回研发补充"
          close={() => setReason(undefined)}
          foot={
            <>
              <Button variant="ghost" onClick={() => setReason(undefined)}>
                取消
              </Button>
              <Button
                disabled={!reason.trim()}
                onClick={() => {
                  returnForEdit(reason)
                  setReason(undefined)
                }}
              >
                确认退回
              </Button>
            </>
          }
        >
          <label className="field">
            退回原因
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </Modal>
      )}
    </div>
  )
}
