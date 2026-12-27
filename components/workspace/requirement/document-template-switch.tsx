import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { t } from '@/lib/i18n'
import { documentSignature, missingSections, templateDocument, type Template } from '@/lib/requirement-document'
import styles from './requirement-document.module.scss'

function replace(editor: Editor, template: Template) {
  const doc = editor.schema.nodeFromJSON(templateDocument(template))
  const tr = closeHistory(editor.state.tr).replaceWith(0, editor.state.doc.content.size, doc.content)
  tr.setDocAttribute('requirementType', doc.attrs.requirementType)
  editor.view.dispatch(tr)
}

export function TemplateSwitch({ editor, template }: { editor: Editor, template: Template }) {
  const last = useRef(template)
  const [choice, setChoice] = useState<'keep' | 'confirm'>()
  useLayoutEffect(() => {
    if (template === last.current || editor.isDestroyed) return
    const previous = last.current
    last.current = template
    const doc = editor.state.doc
    const sample = templateDocument(previous)
    // Never drop custom headings, marks, table structure or assets on a type change.
    const untouched = documentSignature(sample) === documentSignature(doc.toJSON()) || (doc.childCount === 1 && doc.firstChild?.type.name === 'paragraph' && !doc.firstChild.content.size)
    if (untouched) {
      replace(editor, template)
      setChoice(undefined)
    } else {
      editor.view.dispatch(editor.state.tr.setDocAttribute('requirementType', template).setMeta('addToHistory', false))
      setChoice('keep')
    }
  }, [editor, template])
  if (!choice) return null
  const missing = missingSections(editor.state.doc, template)
  function fill() {
    editor.view.dispatch(closeHistory(editor.state.tr))
    editor.chain().focus().insertContentAt(editor.state.doc.content.size, templateDocument(template, missing).content!)
      .scrollIntoView().run()
    setChoice(undefined)
  }
  return <div className={styles.templateNotice} role="status">
    {choice === 'confirm' ? <>
      <span>{t('替换后会清空已有正文，标题和属性保留。')}</span>
      <button type="button" onClick={() => setChoice('keep')}>{t('取消')}</button>
      <button type="button" className="text-danger" onClick={() => {
        replace(editor, template)
        setChoice(undefined)
      }}>{t('确认替换')}</button>
    </> : <>
      <span>{t('已保留原文')}</span>
      {!!missing.size && <button type="button" onClick={fill}>{t('补齐缺失章节')}</button>}
      <button type="button" onClick={() => setChoice('confirm')}>{t('替换正文')}</button>
      <button type="button" aria-label={t('关闭')} onClick={() => setChoice(undefined)}><X size={14} aria-hidden /></button>
    </>}
  </div>
}
