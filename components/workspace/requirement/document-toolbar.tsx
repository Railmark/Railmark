import { createPortal } from 'react-dom'
import type { ChainedCommands, Editor } from '@tiptap/core'
import {
  AtSign, ClipboardCheck, Plus, Bold, ChevronDown, Italic, LayoutTemplate, Link2, List, ListOrdered, Redo2, TextQuote, Underline, Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { t } from '@/lib/i18n'
import { missingSections, templateDocument, templates, validLink, type Template } from '@/lib/requirement-document'
import { DocumentPalette, useInsertKeys, type Palette } from './document-palette'
import { Tip } from '@/components/ui/tip'
import styles from './requirement-document.module.scss'

type Popup = Palette | 'block' | 'templates' | 'confirm' | 'link' | undefined

export function DocumentToolbar({ editor, bubble, embedded, toolbarHost, onError }: {
  toolbarHost?: HTMLElement | null
  editor: Editor, bubble?: CSSProperties, embedded?: boolean, onError: (message: string) => void
}) {
  const [popup, setPopup] = useState<Popup>()
  useInsertKeys(editor, setPopup)
  const [sample, setSample] = useState<Template>('business')
  const [url, setUrl] = useState('')
  const [invalid, setInvalid] = useState(false)
  const toolbar = useRef<HTMLDivElement>(null)
  const items = templates()
  const missing = popup === 'templates' ? missingSections(editor.state.doc, sample) : undefined
  const block = editor.isActive('heading', { level: 2 }) ? t('标题') : editor.isActive('heading') ? t('小标题') : t('正文')

  useEffect(() => {
    if (!popup) return
    function dismiss(event: Event) {
      if (!toolbar.current?.contains(event.target as Node)) setPopup(undefined)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [popup])

  function run(command: (chain: ChainedCommands) => ChainedCommands) {
    setPopup(undefined)
    command(editor.chain().focus()).run()
  }

  function toggle(next: Popup) {
    setPopup(popup === next ? undefined : next)
  }

  function openLink() {
    setInvalid(false)
    setUrl(editor.getAttributes('link').href || '')
    toggle('link')
  }

  function applyLink() {
    const href = url.trim()
    if (!validLink(href)) return setInvalid(true)
    if (editor.state.selection.empty && !editor.isActive('link')) {
      run(chain => chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }))
    } else {
      run(chain => chain.extendMarkRange('link').setLink({ href }))
    }
  }

  function button(Icon: LucideIcon, label: string, action: () => void, pressed?: boolean, disabled = false) {
    return (
      <Tip content={label}>
        <button type="button" className={styles.icon} aria-label={label} aria-pressed={pressed}
          disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={action}>
          <Icon aria-hidden="true" />
        </button>
      </Tip>
    )
  }

  const marks = <>
    {button(Bold, t('粗体'), () => run(chain => chain.toggleBold()), editor.isActive('bold'))}
    {button(Italic, t('斜体'), () => run(chain => chain.toggleItalic()), editor.isActive('italic'))}
    {button(Underline, t('下划线'), () => run(chain => chain.toggleUnderline()), editor.isActive('underline'))}
    {button(Link2, t('链接'), openLink, editor.isActive('link'))}
  </>

  const tools = (
    <div className={styles.toolbar} ref={toolbar} role="group" aria-label={t('正文工具栏')} onKeyDown={event => {
      if (event.key !== 'Escape' || !popup || event.nativeEvent.isComposing) return
      event.preventDefault()
      setPopup(undefined)
      editor.commands.focus()
    }}>
      <button type="button" className={styles.insert} onClick={() => toggle('insert')} aria-expanded={popup === 'insert'}>
        <Plus aria-hidden />{t('插入')}
      </button>
      {button(AtSign, t('引用对象'), () => toggle('reference'), popup === 'reference')}
      {button(ClipboardCheck, t('验收清单'), () => run(chain => chain.insertContent({ type: 'acceptance' })))}
      {!embedded && <button type="button" onClick={() => toggle('block')} aria-expanded={popup === 'block'}>
        {block}<ChevronDown aria-hidden="true" />
      </button>}
      <i />{marks}<i />
      {button(List, t('项目符号'), () => run(chain => chain.toggleBulletList()), editor.isActive('bulletList'))}
      {button(ListOrdered, t('编号列表'), () => run(chain => chain.toggleOrderedList()), editor.isActive('orderedList'))}
      {button(TextQuote, t('引用'), () => run(chain => chain.toggleBlockquote()), editor.isActive('blockquote'))}
      <i />
      {button(Undo2, t('撤销'), () => run(chain => chain.undo()), undefined, !editor.can().undo())}
      {button(Redo2, t('重做'), () => run(chain => chain.redo()), undefined, !editor.can().redo())}
      {embedded ? <span className={styles.shortcut}>{t('空行按 / 插入 · @ 引用')}</span> : <button type="button" className={styles.templates} onClick={() => toggle('templates')}
        aria-expanded={popup === 'templates' || popup === 'confirm'}>
        <LayoutTemplate aria-hidden="true" />{t('模板')}<ChevronDown aria-hidden="true" />
      </button>}

      {editor.isActive('table') && <div className={styles.tableBar}>
        <button type="button" onClick={() => run(c => c.addRowAfter())}>{t('插入行')}</button>
        <button type="button" onClick={() => run(c => c.addColumnAfter())}>{t('插入列')}</button>
        <button type="button" onClick={() => run(c => c.deleteRow())}>{t('删除行')}</button>
        <button type="button" onClick={() => run(c => c.deleteColumn())}>{t('删除列')}</button>
        <button type="button" onClick={() => run(c => c.deleteTable())}>{t('删除表格')}</button>
      </div>}
      {(popup === 'insert' || popup === 'reference') && <DocumentPalette key={popup} editor={editor} mode={popup}
        show={setPopup} close={() => setPopup(undefined)} onError={onError} />}

      {popup === 'block' && <div className={styles.blocks}>
        <button type="button" onClick={() => run(chain => chain.setParagraph())}>{t('正文')}</button>
        <button type="button" onClick={() => run(chain => chain.setHeading({ level: 2 }))}>{t('标题')}</button>
        <button type="button" onClick={() => run(chain => chain.setHeading({ level: 3 }))}>{t('小标题')}</button>
      </div>}

      {popup === 'templates' && <div className={styles.popup}>
        <div className={styles.row}>
          {(Object.keys(items) as Template[]).map(key => (
            <button key={key} type="button" aria-pressed={sample === key} onClick={() => setSample(key)}>{items[key].name}</button>
          ))}
        </div>
        <div className={styles.preview}>
          {items[sample].headings.map(title => <div key={title}>{title}</div>)}
          {sample === 'blank' && t('从空白段落开始')}
        </div>
        <span className="text-muted">{sample === 'blank' ? t('从空白文档重新起稿。')
          : missing?.size ? t('补齐时保留已写内容。') : t('已包含全部章节')}</span>
        <div className={styles.row}>
          <button type="button" onClick={() => setPopup('confirm')}>{t('替换草稿')}</button>
          {sample !== 'blank' && <button type="button" disabled={!missing?.size} className={styles.primary}
            onClick={() => run(chain => chain.insertContentAt(editor.state.doc.content.size, templateDocument(sample, missing).content!))}>
            {t('补齐缺失章节')}
          </button>}
        </div>
      </div>}

      {popup === 'confirm' && <div className={styles.popup}>
        <b>{t('改用「{0}」？', items[sample].name)}</b>
        <p>{t('当前正文将被清空。保存前可以撤销。')}</p>
        <div className={styles.row}>
          <button type="button" onClick={() => setPopup('templates')}>{t('返回')}</button>
          <button type="button" className={styles.primary}
            onClick={() => run(chain => chain.setContent(templateDocument(sample)).command(({ tr }) => {
              tr.setDocAttribute('requirementType', sample === 'blank' ? null : sample)
              return true
            }))}>{t('确认替换')}</button>
        </div>
      </div>}

      {popup === 'link' && <div className={styles.popup}>
        <input aria-label={t('链接地址')} autoFocus type="text" inputMode="url" placeholder="https://" value={url}
          aria-invalid={invalid} onChange={event => { setUrl(event.target.value); setInvalid(false) }}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            applyLink()
          }} />
        {invalid && <span role="alert" className="text-danger">{t('请输入完整的 http 或 https 链接')}</span>}
        <div className={styles.row}>
          {editor.isActive('link') && <button type="button"
            onClick={() => run(chain => chain.extendMarkRange('link').unsetLink())}>{t('移除链接')}</button>}
          <button type="button" className={styles.primary} onClick={applyLink}>{t('应用链接')}</button>
        </div>
      </div>}
    </div>
  )
  return <>
    {toolbarHost ? createPortal(tools, toolbarHost) : tools}
    {bubble && !popup && <div className={styles.bubble} style={bubble} aria-label={t('选区格式')} role="group">{marks}</div>}
  </>
}
