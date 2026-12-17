import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  FileText,
  History,
  MessagesSquare,
  Monitor,
  PanelRight,
} from 'lucide-react'
import { Queue, Properties, State } from './common'
import { Composer } from './composer'
import { Thread } from './discussion'
import { Timeline } from './decision'
import { DecisionPanel } from './decision-panel'
import { issues } from './model'
import { usePreview } from './use-preview'
import { PreviewDialogs } from './preview-dialogs'
import '@fontsource-variable/geist'
import '../../../app/globals.css'
import '../../../styles/workspace.scss'
import './preview.css'
import './panes.css'
import './timeline.css'
import './decision.css'
import './thread.css'
import './composer.css'
import './overlay.css'
import './responsive.css'
import './compact.css'
import { Toolbar } from './toolbar'

function App() {
  const demo = usePreview()
  const {
    s,
    open,
    viewRev,
    phone,
    preview,
    toast,
    session,
    err,
    invoke,
    filterKey,
    remember,
    jumpFrom,
    setFrom,
    fold,
    toggle,
    full,
    expand,
    scroll,
    item,
    idx,
    rounds,
    current,
    entries,
    related,
    missing,
    draftKey,
    draft,
    reply,
    rid,
    response,
    change,
    top,
    view,
    mark,
    jump,
    seeTalk,
    choose,
    as,
    create,
    decide,
    setDraft,
    startReply,
    send,
  } = demo
  const queue = <Queue s={s} select={choose} />
  const props = <Properties item={item} rounds={rounds} view={view} />
  const switchDevice = () => {
    preview(!phone)
    open(null)
  }
  return (
    <div className={'sandbox' + (phone ? ' phone-mode' : '')}>
      {phone && (
        <div className="device-line">
          <span>手机预览 · 390 px</span>
          <button onClick={switchDevice}>
            <Monitor size={15} />
            返回桌面
          </button>
        </div>
      )}
      <div className="device">
        <div className="work">
          <Toolbar demo={demo} switchDevice={switchDevice} />
          <aside className="left">{queue}</aside>
          <div className="center">
            <div className="sticky-head">
              <div className="row eyebrow">
                <span>RM-{item.id}</span>
                {!jumpFrom && <State item={item} />}
                {jumpFrom && (
                  <button
                    className="row link back-ref"
                    onClick={() => {
                      const r = rounds.find((x) => x.rev === jumpFrom)
                      if (r) view(r)
                    }}
                  >
                    <ArrowLeft size={13} />
                    返回交接第 {jumpFrom} 版
                  </button>
                )}
                <div className="row pager push">
                  <span>
                    {idx + 1} / {issues.length}
                  </span>
                  <button
                    className="icon"
                    aria-label="上一条需求"
                    disabled={!idx}
                    onClick={() => choose(issues[idx - 1].id)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    className="icon"
                    aria-label="下一条需求"
                    disabled={idx === issues.length - 1}
                    onClick={() => choose(issues[idx + 1].id)}
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button className="icon open-props" aria-label="属性与交接记录" onClick={() => open('props')}>
                    <PanelRight size={17} />
                  </button>
                </div>
              </div>
              <div className="row headline">
                <h1>{item.title}</h1>
                <button className="jump row push" aria-label="定位讨论" onClick={seeTalk}>
                  <MessagesSquare size={15} />
                  讨论 {entries.length}
                  {missing.length > 0 && <span>{missing.length} 未读</span>}
                </button>
              </div>
            </div>
            <main ref={scroll} key={item.id} aria-label="需求详情">
              {current && (
                <section id="handoff" tabIndex={-1}>
                  <div className="row">
                    <button className="row section-toggle" onClick={() => toggle(!fold)} aria-expanded={!fold}>
                      <History size={16} />
                      交接时间线
                      <ChevronDown size={14} />
                    </button>
                    {fold && (
                      <small className="push">
                        第 {current.rev} 版 ·{' '}
                        {current.state === 'pending'
                          ? '待确认'
                          : current.state === 'returned'
                            ? '待补充'
                            : current.state === 'done'
                              ? '已接收'
                              : '已确认'}
                      </small>
                    )}
                  </div>
                  {!fold && (
                    <>
                      <Timeline
                        rounds={rounds}
                        viewed={current}
                        select={(r) => {
                          viewRev(r.rev)
                          setFrom(undefined)
                        }}
                      />
                      <DecisionPanel
                        key={current.rev + '-' + s.who}
                        item={item}
                        who={s.who}
                        entries={entries}
                        rounds={rounds}
                        viewed={current}
                        view={view}
                        locate={(i) => jump(i, true)}
                        switchTo={(id) => as(id, true)}
                        answer={response}
                        edit={(v) => remember((m) => ({ ...m, [rid]: v }))}
                        save={() => decide('draft')}
                        sign={() => decide('signed')}
                        resume={() => decide('done')}
                        returnForEdit={(r) => decide('returned', r)}
                        redo={() =>
                          create(
                            entries.find((c) => c.id === current.sources[0])!,
                            current,
                          )
                        }
                      />
                    </>
                  )}
                </section>
              )}
              <section className="brief">
                <button className="row section-toggle" aria-expanded={full} onClick={() => expand(!full)}>
                  <FileText size={16} />
                  需求内容<small>{item.tasks.length ? '· ' + item.tasks.length + ' 个子任务' : ''}</small>
                  <ChevronDown size={14} />
                </button>
                <p>{item.summary}</p>
                {full && (
                  <div className="brief-detail">
                    <p>
                      <b>验收条件</b>　{item.accept}
                    </p>
                    {item.tasks.map((x, i) => (
                      <div className="row task" key={x}>
                        <Circle size={13} />
                        RM-{249 + i}
                        <b>{x}</b>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <Thread
                key={item.id + '-' + filterKey + '-' + s.who}
                entries={entries}
                who={s.who}
                item={item}
                rounds={rounds}
                notes={related}
                reply={startReply}
                convert={create}
                read={(id) => change((t) => mark(t, s.who, s.item, id))}
                view={view}
                jump={(i) => jump(i)}
                composer={() => startReply()}
                goTop={top}
              />
            </main>
            <Composer
              key={draftKey}
              me={s.who}
              value={draft}
              change={setDraft}
              reply={reply}
              clear={() => setDraft({ ...draft, reply: undefined })}
              send={send}
              error={err}
              invoke={invoke}
              back={jump}
            />
          </div>
          <aside className="right">{props}</aside>
        </div>
      </div>
      <PreviewDialogs data={demo} queue={queue} properties={props} />
      {(toast || session) && (
        <div className="rm-preview-note" role="status">
          {toast || '本机存储不可用，刷新后将重置'}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
