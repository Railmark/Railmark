import { BookOpen, Check, Moon, RotateCcw, Sun, WifiOff } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Face, Modal } from './common'
import { Convert } from './decision'
import { people, issues, initial, label } from './model'
import { type ReactNode } from 'react'
import { type usePreview } from './use-preview'

export function PreviewDialogs({
  data,
  queue,
  properties: props,
}: {
  data: ReturnType<typeof usePreview>
  queue: ReactNode
  properties: ReactNode
}) {
  const {
    s,
    setState,
    panel,
    open,
    viewRev,
    simulate,
    mock,
    fail,
    refresh,
    form,
    setForm,
    remember,
    toggle,
    expand,
    item,
    entries,
    notes,
    unread,
    tip,
    change,
    top,
    as,
    request,
    visit,
  } = data
  return (
    <>
      {panel === 'draft' && form && (
        <Convert item={item} form={form} set={setForm} close={() => open(null)} entries={entries} submit={request} />
      )}
      {panel && panel !== 'draft' && (
        <Modal
          title={
            {
              queue: '需求队列',
              props: '属性与交接记录',
              role: '切换演示身份',
              notice: '消息提醒',
              more: '演示选项',
              reset: '重置本地样稿？',
              guide: '体验一次需求讨论',
            }[panel]
          }
          close={() => open(null)}
          foot={
            panel === 'reset' ? (
              <>
                <Button variant="ghost" onClick={() => open(null)}>
                  取消
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    const t = initial()
                    t.dark = s.dark
                    setState(t)
                    open(null)
                    viewRev(undefined)
                    remember({})
                    toggle(false)
                    expand(false)
                    refresh((k) => k + 1)
                    setForm(undefined)
                    mock(false)
                    fail('')
                    top()
                    tip('已恢复初始样例')
                  }}
                >
                  确认重置
                </Button>
              </>
            ) : undefined
          }
        >
          {panel === 'queue' && queue}
          {panel === 'props' && props}
          {panel === 'role' && (
            <>
              <p className="muted">不同身份拥有各自的消息与草稿。仅模拟本机操作。</p>
              {people.map((p) => (
                <button className="pick-user row" key={p.id} onClick={() => as(p.id)}>
                  <Face id={p.id} />
                  <span>
                    <b>
                      {p.name} #{p.id}
                    </b>
                    <small>
                      {p.team} · {p.role}
                    </small>
                  </span>
                  {p.id === s.who ? (
                    <Check className="push hot" size={17} />
                  ) : (
                    <small className="push">{s.notes.filter((n) => n.to === p.id && !n.read).length || ''}</small>
                  )}
                </button>
              ))}
            </>
          )}
          {panel === 'more' && (
            <div className="options">
              <button onClick={() => open('guide')}>
                <BookOpen />
                体验说明
              </button>
              <button
                onClick={() => {
                  change((t) => (t.dark = !t.dark))
                  open(null)
                }}
              >
                {s.dark ? <Sun /> : <Moon />}
                {s.dark ? '切换到浅色' : '切换到深色'}
              </button>
              <button
                onClick={() => {
                  mock(!simulate)
                  open(null)
                  tip(simulate ? '已关闭失败模拟' : '下一条评论将模拟发送失败')
                }}
              >
                <WifiOff />
                {simulate ? '关闭失败模拟' : '模拟下次评论发送失败'}
              </button>
              <button onClick={() => open('reset')}>
                <RotateCcw />
                重置本地样稿
              </button>
            </div>
          )}
          {panel === 'guide' && (
            <div className="guide">
              <p>当前是离线交互样稿。所有身份、提醒和签署均为模拟，不会发送给真实成员。</p>
              <ol>
                <li>以研发林川 #102 的身份打开 RM-248，回复陈蔚的评论，用 @ 选择同事。</li>
                <li>选“转为待确认事项”，核对原话、问题和适用范围后提交。</li>
                <li>切换为周予安，填写产品结论，最终确认。</li>
                <li>切回林川，继续研发。从原评论查看正式结论，或从结论查看原话。</li>
              </ol>
              <p className="muted">在右上角切换身份。更多选项可模拟失败或重置本地数据。</p>
              <Button onClick={() => open(null)}>知道了</Button>
            </div>
          )}
          {panel === 'reset' && <p>本浏览器中本样稿新增的评论、草稿、消息与确认记录将清除。正式应用不受影响。</p>}
          {panel === 'notice' && (
            <>
              <p className="muted">
                {label(s.who)} · {unread.length} 条未读
              </p>
              {notes.length ? (
                notes.map((n) => (
                  <button key={n.id} className="notify" onClick={() => visit(n)}>
                    <span className="row">
                      <Face id={n.from} sm />
                      <b>{label(n.from)}</b>
                      {n.msg}
                      {!n.read && <i className="new" />}
                      <small className="push">{n.time}</small>
                    </span>
                    <span>
                      RM-{n.item} · {issues.find((i) => i.id === n.item)?.title}
                      {n.rev ? ' · 第 ' + n.rev + ' 版' : ''}
                    </span>
                  </button>
                ))
              ) : (
                <p className="empty">暂无提醒</p>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  )
}
