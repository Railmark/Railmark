import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { diffLines } from 'diff'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import type { CollabDoc } from '@/lib/collab/types'
import { progress } from '@/lib/collab/questions'
import { t } from '@/lib/i18n'
import { dockAction } from './decision-state'
import { actorName, statusLabel, time, useSession } from './context'
import { DocumentBody, type PendingComment } from './annotations'
import styles from './canvas.module.scss'

export function Reader({ doc, annotate, commentCount, review }: {
  doc: CollabDoc, annotate: boolean, commentCount: number, review: (draft: PendingComment) => void
}) {
  const view = useSession()
  const { comparison, docAnchor, session } = view
  const action = dockAction(view)
  const card = action.kind === 'questions' && session.messages.find(message => message.id === action.anchor)
  const questions = card ? progress(session, card).visible : []
  const kind = { requirement: t('需求页'), plan: t('实施方案'), report: t('验收报告') }[doc.kind]
  const updated = new Date(doc.createdAt)
  const author = actorName(view, doc.actorId)
  const viewport = useRef<HTMLDivElement>(null)
  const toc = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  const [chapter, setChapter] = useState(0)
  const headings = useMemo(() => doc.markdown.split('\n').flatMap((line, i) => {
    const heading = line.match(/^##+\s+(.+)/)
    return heading ? [{ text: heading[1], line: i + 1 }] : []
  }), [doc.markdown])

  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    const target = Array.from(el.querySelectorAll<HTMLElement>('[data-anchor]')).find(item => item.dataset.anchor === docAnchor)
    if (target) target.scrollIntoView({ block: 'center' })
    else el.scrollTop = 0
  }, [doc.id, docAnchor, comparison])

  function updateHeading() {
    const offset = toc.current?.getBoundingClientRect().bottom ?? 0
    const matching = Array.from(viewport.current?.querySelectorAll<HTMLElement>('[data-heading]') ?? [])
      .findLast(item => item.getBoundingClientRect().top <= offset + 12)
    setChapter(Number(matching?.dataset.heading ?? 0))
  }

  function jump(line: number) {
    const el = viewport.current
    const target = el?.querySelector<HTMLElement>('[data-heading="' + line + '"]')
    if (!target || !el) return
    const top = target.getBoundingClientRect().top - el.getBoundingClientRect().top - (toc.current?.offsetHeight ?? 0) - 12
    el.scrollBy({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  function jumpToComments() {
    const button = viewport.current?.querySelector<HTMLButtonElement>('[data-inline-comments] button')
    if (!button) return
    if (button.getAttribute('aria-expanded') === 'false') button.click()
    button.focus({ preventScroll: true })
    button.scrollIntoView({ block: 'center' })
  }

  return <ScrollArea className="flex-1" viewportProps={{ ref: viewport, className: styles.scroll, onScroll: updateHeading }}>
    <article className={styles.article}>
      <div className={styles.metadata}>
        <span>{session.requirementKey} / {kind}</span>
        <Tip content={updated.toLocaleString()}><span>{t('{0} 更新于 {1}', author, time(updated))}</span></Tip>
        <span>{statusLabel(session, view.myActorId)}</span>
      </div>
      <h1 className={styles.title}>{doc.title}</h1>
      {action.kind === 'questions' && questions.length > 0 && <div className={styles.questions}>
        <div>
          <strong>{t('{0} 项待你回答', questions.length)}</strong>
          <p>{questions[0].question}</p>
        </div>
        <Button size="sm" onClick={() => view.back(action.anchor)}>{t('查看题单')}<ArrowUpRight /></Button>
      </div>}
      <div className={styles.summary}>
        <span>v{doc.version}</span>
        <p>{doc.summary}</p>
        {!comparison && commentCount > 0 && <Button size="sm" variant="ghost" onClick={jumpToComments}>
          {t('{0} 条批注', commentCount)}
        </Button>}
      </div>
      {comparison ? <Difference before={comparison} current={doc} /> : <>
        {headings.length > 0 && <nav className={styles.toc} ref={toc} aria-label={t('目录')}>
          <Button variant="ghost" size="sm" className="w-full justify-between" aria-expanded={open} onClick={() => setOpen(!open)}>
            {t('目录')}<ChevronDown size={14} />
          </Button>
          {open && <ScrollArea className="max-h-[20dvh]" viewportProps={{ className: 'max-h-[20dvh]' }}>
            <div className="flex flex-wrap gap-1.5 px-3 pb-3">
              {headings.map(item => <Button key={item.line} size="xs" variant={chapter === item.line ? 'secondary' : 'ghost'}
                aria-current={chapter === item.line ? 'location' : undefined} onClick={() => jump(item.line)}>
                {item.text}
              </Button>)}
            </div>
          </ScrollArea>}
        </nav>}
        <DocumentBody doc={doc} annotate={annotate} review={review} />
      </>}
    </article>
  </ScrollArea>
}

function Difference({ before, current }: { before: CollabDoc, current: CollabDoc }) {
  const changes = useMemo(() => diffLines(before.markdown, current.markdown, { maxEditLength: 4000 }), [before, current])
  return <section className={styles.diff}>
    <h2>v{before.version} → v{current.version}</h2>
    {(changes ?? [{ value: before.markdown, removed: true }, { value: current.markdown, added: true }]).map((chunk, index) =>
      <pre key={index} data-change={chunk.added ? 'insert' : chunk.removed ? 'delete' : undefined}>
        {chunk.value}
      </pre>)}
  </section>
}
