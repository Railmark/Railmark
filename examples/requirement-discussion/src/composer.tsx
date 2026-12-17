import { useLayoutEffect, useRef, useState } from 'react'
import { AtSign, Send, X, CornerDownRight, AlertCircle } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Face } from './common'
import { people, label, at, type Entry, type Draft } from './model'

export function Composer({
  me,
  value,
  change,
  reply,
  clear,
  send,
  error,
  invoke,
  back,
}: {
  me: number
  value: Draft
  change: (d: Draft) => void
  reply?: Entry
  clear: () => void
  send: () => void
  error: string
  invoke: number
  back: (id: number) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [range, set] = useState<{ start: number; end: number; needle: string }>()
  const [selected, choose] = useState(0)
  const candidates = people.filter((p) => (p.name + p.role + p.team + p.id).includes(range?.needle || ''))
  const active = candidates[selected]
  useLayoutEffect(() => {
    if (invoke) {
      set(undefined)
      ref.current?.focus({ preventScroll: true })
    }
  }, [invoke])
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 116) + 'px'
  }, [value.body])
  function suggest(el: HTMLTextAreaElement) {
    const pos = el.selectionStart,
      m = el.value.slice(0, pos).match(/@([^@\s#]{0,12})$/)
    if (!m) {
      set(undefined)
      return
    }
    set({ start: pos - m[0].length, end: pos, needle: m[1] })
    choose(0)
  }
  function mention(id: number) {
    if (!range) return
    const prefix = value.body.slice(0, range.start) + at(id) + ' '
    change({ ...value, body: prefix + value.body.slice(range.end), tags: [...new Set([...value.tags, id])] })
    set(undefined)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(prefix.length, prefix.length)
    })
  }
  function trigger() {
    if (range) {
      set(undefined)
      return
    }
    const el = ref.current!
    const pos = el.selectionStart
    const cursor = pos + 1
    change({ ...value, body: value.body.slice(0, pos) + '@' + value.body.slice(el.selectionEnd) })
    set({ start: pos, end: cursor, needle: '' })
    choose(0)
    el.focus()
    requestAnimationFrame(() => el.setSelectionRange(cursor, cursor))
  }
  const text = value.body.trim()
  return (
    <div className="compose-wrap">
      {error && (
        <p className="form-error" role="alert">
          <AlertCircle size={15} />
          {error}
        </p>
      )}
      {reply && (
        <div className="reply-context row">
          <CornerDownRight size={15} />
          <button className="reply-ref" onClick={() => back(reply.id)}>
            回复 {label(reply.author)} · {reply.body}
          </button>
          <button className="icon push" aria-label="取消回复" onClick={clear}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className="compose-box" data-empty={!text && !reply}>
        {range && (
          <div className="mention-list" role="listbox" id="mention-list" aria-label="提及成员">
            <div className="meta row">
              提及成员 <small className="push">按姓名、岗位或编号查找</small>
            </div>
            {candidates.map((u, i) => (
              <button
                key={u.id}
                role="option"
                id={'m-' + u.id}
                aria-selected={selected === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mention(u.id)}
                onMouseEnter={() => choose(i)}
              >
                <Face id={u.id} sm />
                <strong>{u.name}</strong> #{u.id}
                <span className="push">
                  {u.team} · {u.role}
                </span>
              </button>
            ))}
            {!candidates.length && <p className="empty">没有找到这位成员</p>}
          </div>
        )}
        <div className="input-line">
          <Face id={me} sm />
          <textarea
            aria-label="评论内容"
            ref={ref}
            rows={1}
            value={value.body}
            placeholder={reply ? '写下你的回复…' : '参与讨论，输入 @ 提及成员…'}
            aria-autocomplete="list"
            aria-controls={range ? 'mention-list' : undefined}
            aria-activedescendant={range && active ? 'm-' + active.id : undefined}
            onChange={(e) => {
              change({ ...value, body: e.target.value })
              suggest(e.target)
            }}
            onClick={(e) => suggest(e.currentTarget)}
            onBlur={() => setTimeout(() => set(undefined), 140)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                if (range) set(undefined)
                else if (reply) clear()
                return
              }
              if (range && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && candidates.length) {
                e.preventDefault()
                choose((selected + (e.key === 'ArrowDown' ? 1 : -1) + candidates.length) % candidates.length)
                return
              }
              if (range && active && e.key === 'Enter') {
                e.preventDefault()
                mention(active.id)
                return
              }
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && text) {
                e.preventDefault()
                set(undefined)
                send()
              }
            }}
          />
        </div>
        <div className="row compose-actions">
          <button
            className="icon"
            aria-label="提及成员"
            title="提及成员"
            onMouseDown={(e) => e.preventDefault()}
            onClick={trigger}
          >
            <AtSign size={17} />
          </button>
          <small>{text ? '本地草稿' : '仅在本机演示'}</small>
          <span className="push shortcut">⌘ / Ctrl + Enter</span>
          <Button
            className="primary-send"
            disabled={!text}
            onClick={() => {
              set(undefined)
              send()
            }}
          >
            <Send size={14} />
            {error ? '重试发送' : reply ? '发送回复' : '发送评论'}
          </Button>
        </div>
      </div>
    </div>
  )
}
