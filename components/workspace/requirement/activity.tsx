'use client'

import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { ChevronRight, Clock3, MessageSquarePlus } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import { CLOUD_LOGS_EVENT } from '@/lib/cloud/use-cloud-realtime'
import type { LogEntry } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { useNoteDrafts } from '@/lib/note-drafts'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Textarea } from '@/components/ui/textarea'
import styles from './handoff.module.scss'

export function useActivityLogs(id: number, updatedAt: string, saving = false) {
  const [result, setResult] = useState<LogEntry[]>()
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (saving) return
    let ignore = false
    WorkspaceAdapter.loadLogs(id).then(entries => {
      if (ignore) return
      setResult(entries)
      setLoadError('')
    }).catch(error => {
      if (!ignore) setLoadError(readableError(error))
    })
    return () => { ignore = true }
  }, [id, saving, updatedAt, attempt])

  useEffect(() => {
    const onLogs = (event: Event) => {
      const detail = (event as CustomEvent<{ requirementId?: number }>).detail
      if (detail?.requirementId === id) setAttempt(value => value + 1)
    }
    window.addEventListener(CLOUD_LOGS_EVENT, onLogs)
    return () => window.removeEventListener(CLOUD_LOGS_EVENT, onLogs)
  }, [id])

  return { result, loadError, retry: () => setAttempt(value => value + 1) }
}

export function Activity({ id, updatedAt, onChanged, readOnly = false }: {
  id: number, updatedAt: string, onChanged: () => void, readOnly?: boolean
}) {
  const text = useNoteDrafts(state => state.noteDrafts[id] ?? '')
  const setNoteDraft = useNoteDrafts(state => state.setNoteDraft)
  const saving = useNoteDrafts(state => state.savingNotes.has(id))
  const saveNote = useNoteDrafts(state => state.saveNote)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(!!text)
  const contentId = useId()

  const { result, loadError, retry } = useActivityLogs(id, updatedAt, saving)

  async function addNote(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!text.trim() || saving || readOnly) return
    setError('')
    try {
      await saveNote(id, text)
      onChanged()
    } catch (error) {
      setError(readableError(error))
    }
  }

  return (
    <section aria-label={t('修改日志')}>
      <h2>
        <button type="button" className={styles.toggle} aria-controls={contentId} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Clock3 aria-hidden="true" className="size-4 shrink-0" />{t('修改日志')}
          <span className="text-xs font-normal text-muted">{result?.length ?? '—'}</span>
          <ChevronRight aria-hidden="true" className="ms-auto size-4 shrink-0" />
        </button>
      </h2>
      <div id={contentId} hidden={!open}>
        {!readOnly && <form onSubmit={addNote} className={styles.note}>
          <Textarea aria-label={t('日志内容')} placeholder={t('记录本次改动或联调进展…')} rows={2} value={text}
            disabled={saving} onChange={event => setNoteDraft(id, event.target.value)} />
          <div className="my-2 flex justify-end">
            <Button type="submit" size="xs" variant="ghost" disabled={saving || !text.trim()}>
              <MessageSquarePlus />{saving ? t('保存中') : t('记一条日志')}
            </Button>
          </div>
          <ErrorLine message={error} />
        </form>}
        {loadError && (
          <div className="mb-2 space-y-2">
            <ErrorLine message={t('日志读取失败：{0}', loadError)} />
            <Button type="button" size="xs" variant="outline" onClick={retry}>{t('重试')}</Button>
          </div>
        )}
        <ol>
          {result?.map(entry => (
            <li key={entry.id} className="border-t border-separator py-[9px]">
              <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                <span>{entry.kind === 'bot' ? t('Bot 执行') : entry.kind === 'note' ? t('工作日志') : t('自动记录')}</span>
                {entry.kind === 'note' && <span>{entry.actorId ? t('成员 #') + entry.actorId : t('历史记录 · 作者未知')}</span>}
                <time dateTime={entry.createdAt}>{displayDate(entry.createdAt, 'time')}</time>
              </div>
              <p className="rm-prose text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">{entry.text}</p>
            </li>
          ))}
          {!result && !loadError && <li><ContentSkeleton label={t('正在读取日志…')} /></li>}
          {result?.length === 0 && <li className="py-6 text-center text-xs text-muted">{t('暂无日志记录')}</li>}
        </ol>
      </div>
    </section>
  )
}
