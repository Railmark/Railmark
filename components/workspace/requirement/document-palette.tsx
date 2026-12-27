import type { ChainedCommands, Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import {
  AtSign, CircleAlert, ClipboardCheck, CodeXml, File, FolderGit2, Heading, Heading2, Image, Info,
  Lightbulb, List, ListOrdered, MessageSquareWarning, Minus, Quote, Search, Table2, TriangleAlert,
  Type, User, type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useTeamStore } from '@/lib/cloud/team-store'
import { chooseFile } from '@/lib/document-attachments'
import { callouts } from '@/lib/document-blocks'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import styles from './document-palette.module.scss'

export type Palette = 'insert' | 'reference'

interface Choice {
  key: string
  label: string
  hint?: string
  icon: ReactNode
  run: () => void
}

function insertChoices(editor: Editor, refs: () => void, onError: (message: string) => void) {
  const rows: Choice[] = []
  function add(key: string, Icon: LucideIcon, label: string, command: (chain: ChainedCommands) => ChainedCommands, hint?: string) {
    rows.push({ key, label, hint, icon: <Icon />, run: () => {
      editor.view.dispatch(closeHistory(editor.state.tr))
      command(editor.chain().focus()).scrollIntoView().run()
    } })
  }
  add('check', ClipboardCheck, t('验收清单'), chain => chain.insertContent({ type: 'acceptance' }))
  rows.push({ key: 'reference', icon: <AtSign />, label: t('引用对象'), hint: '@', run: refs })
  add('table', Table2, t('表格'), chain => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))
  for (const [key, label, Icon] of [['image', t('图片'), Image], ['file', t('文件附件'), File]] as const) {
    rows.push({ key, label, icon: <Icon />, hint: '≤ 512 KB', run: () => chooseFile(editor, key === 'image', onError) })
  }
  const icons = { NOTE: Info, IMPORTANT: MessageSquareWarning, TIP: Lightbulb, WARNING: TriangleAlert, CAUTION: CircleAlert }
  for (const kind of Object.keys(callouts) as Array<keyof typeof callouts>) {
    add(kind, icons[kind], callouts[kind](), chain => chain.insertContent({ type: 'callout', attrs: { kind } }), kind)
  }
  add('heading', Heading, t('标题'), chain => chain.setHeading({ level: 2 }))
  add('subheading', Heading2, t('小标题'), chain => chain.setHeading({ level: 3 }))
  add('text', Type, t('正文'), chain => chain.setParagraph())
  add('unordered', List, t('项目符号'), chain => chain.toggleBulletList())
  add('ordered', ListOrdered, t('编号列表'), chain => chain.toggleOrderedList())
  add('quote', Quote, t('引用'), chain => chain.toggleBlockquote())
  add('code', CodeXml, t('代码块'), chain => chain.toggleCodeBlock())
  add('line', Minus, t('分割线'), chain => chain.setHorizontalRule())
  return rows
}

function references(editor: Editor) {
  const { actors, activeTeamId } = useTeamStore.getState()
  const { data } = useWorkspace.getState()
  const rows: Choice[] = []
  function add(kind: string, id: number, label: string, hint: string, icon: ReactNode) {
    rows.push({ key: kind + id, label, hint, icon, run: () => editor.chain().focus().insertContent([
      { type: 'reference', attrs: { kind, id, label } }, { type: 'text', text: ' ' },
    ]).scrollIntoView().run() })
  }
  for (const actor of actors) {
    if (!actor.enabled || (activeTeamId && actor.teamId !== activeTeamId)) continue
    const { id, kind, displayName: name } = actor
    if (kind === 'bot') add(kind, id, name, 'Bot', <BotCharacterAvatar size={19} avatar={actor.botConfig?.avatar}
      seed={{ id, name, role: actor.botRole }} />)
    else add(kind, id, name, t('成员'), <User />)
  }
  for (const item of data?.requirements ?? []) add('requirement', item.id, item.key + ' ' + item.title, t('需求'), <CircleAlert />)
  for (const project of data?.projects ?? []) add('project', project.id, project.name, t('项目'), <FolderGit2 />)
  return rows
}

export function useInsertKeys(editor: Editor, show: (mode: Palette) => void) {
  useEffect(() => {
    const root = editor.view.dom
    function trigger(event: KeyboardEvent) {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || !editor.isEditable || editor.isActive('codeBlock')) return
      const { $from, empty } = editor.state.selection
      if (!empty || !$from.parent.isTextblock) return
      if (event.key === '/' && $from.parentOffset === 0) show('insert')
      else if (event.key === '@' && !/[a-z0-9._-]$/i.test($from.nodeBefore?.text ?? '')) show('reference')
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    root.addEventListener('keydown', trigger, true)
    return () => root.removeEventListener('keydown', trigger, true)
  }, [editor, show])
}

export function DocumentPalette({ editor, mode, show, close, onError }: {
  editor: Editor, mode: Palette, show: (mode: Palette) => void, close: () => void, onError: (message: string) => void
}) {
  const [query, search] = useState('')
  const [index, select] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const title = mode === 'reference' ? t('搜索成员、Bot、需求或项目') : t('搜索可插入内容')
  const [choices] = useState(() => mode === 'reference' ? references(editor)
    : insertChoices(editor, () => show('reference'), onError))
  const rows = choices.filter(row => [row.label, row.hint, row.key].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  function choose(row: Choice) {
    close()
    row.run()
  }
  useLayoutEffect(() => {
    const target = list.current?.querySelector('[aria-selected="true"]')
    target?.scrollIntoView({ block: 'nearest' })
  }, [index, query])
  return <div className={styles.panel} ref={list}>
    <label>
      <Search aria-hidden />
      <input type="text" autoFocus role="combobox" aria-label={title} placeholder={title} aria-expanded aria-controls={id}
        aria-activedescendant={rows.length ? id + '-' + index : undefined} value={query}
        onChange={event => { search(event.target.value); select(0) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          if (!rows.length) return
          if (event.key === 'Enter') choose(rows[index])
          else select((index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
        }} />
    </label>
    <ScrollArea viewportProps={{ size: 0, className: styles.options }}>
      <div id={id} role="listbox" aria-label={title}>
        {rows.map((row, i) => <button type="button" role="option" key={row.key} id={id + '-' + i} tabIndex={-1}
          aria-selected={i === index} onMouseDown={event => event.preventDefault()} onClick={() => choose(row)}>
          <span aria-hidden>{row.icon}</span><span className="truncate">{row.label}</span><small>{row.hint}</small>
        </button>)}
      </div>
      {!rows.length && <p role="status" className="py-3 text-center text-muted">{t('没有匹配项')}</p>}
    </ScrollArea>
  </div>
}
