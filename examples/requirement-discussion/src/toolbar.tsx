import { Bell, ChevronDown, ChevronRight, Moon, MoreHorizontal, PanelLeft, Smartphone, Sun } from 'lucide-react'
import { Face } from './common'
import { label } from './model'
import type { usePreview } from './use-preview'
export function Toolbar({ demo, switchDevice }: { demo: ReturnType<typeof usePreview>; switchDevice: () => void }) {
  const { s, open, change, unread, person } = demo
  return (
    <>
      <div className="brand row">
        <span className="brand-mark" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <strong>Railmark</strong>
        <span className="space-label">海棠电商</span>
      </div>
      <header className="toolbar row">
        <button className="icon open-queue" aria-label="打开需求队列" onClick={() => open('queue')}>
          <PanelLeft size={18} />
        </button>
        <div className="crumb row">
          <span>V1.9 · 交易提效</span>
          <ChevronRight size={13} />
          <b>需求详情</b>
        </div>
        <div className="row tools push">
          <button className="demo" onClick={() => open('guide')}>
            本地演示
          </button>
          <button className="icon device-button" aria-label="手机预览" title="手机预览" onClick={switchDevice}>
            <Smartphone size={17} />
            <span>手机预览</span>
          </button>
          <button
            className="icon theme"
            aria-label="切换明暗主题"
            title="切换明暗主题"
            onClick={() => change((t) => (t.dark = !t.dark))}
          >
            {s.dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button className="icon bell" aria-label={'消息提醒，' + unread.length + ' 条未读'} onClick={() => open('notice')}>
            <Bell size={17} />
            {!!unread.length && <i className="new" />}
          </button>
          <button className="row role" aria-label={'切换身份，当前' + label(s.who)} onClick={() => open('role')}>
            <Face id={s.who} sm />
            <span className="who-wide">
              {person.name} · {person.role}
            </span>
            <b className="who-short">
              {person.name}
              {s.who === 102 || s.who === 106 ? ' #' + s.who : ''}
            </b>
            <ChevronDown size={13} />
          </button>
          <button className="icon" aria-label="更多演示选项" onClick={() => open('more')}>
            <MoreHorizontal size={19} />
          </button>
        </div>
      </header>
    </>
  )
}
