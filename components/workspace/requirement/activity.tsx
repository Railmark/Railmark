'use client'

import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { ArrowUp, Bot, Clock3, GitCommitHorizontal } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { CLOUD_LOGS_EVENT } from '@/lib/cloud/use-cloud-realtime'
import type { LogEntry } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { useNoteDrafts } from '@/lib/note-drafts'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Textarea } from '@/components/ui/textarea'
import { Tip } from '@/components/ui/tip'
import styles from './activity-timeline.module.scss'

type ActivityFilter = 'all' | 'change' | 'note'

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
  const actors = useTeamStore(state => state.actors)
  const text = useNoteDrafts(state => state.noteDrafts[id] ?? '')
  const setNoteDraft = useNoteDrafts(state => state.setNoteDraft)
  const saving = useNoteDrafts(state => state.savingNotes.has(id))
  const saveNote = useNoteDrafts(state => state.saveNote)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<ActivityFilter>('all')

  const { result, loadError, retry } = useActivityLogs(id, updatedAt, saving)

  const filtered = useMemo(() => {
    if (!result) return undefined
    if (filter === 'all') return result
    if (filter === 'note') return result.filter(entry => entry.kind === 'note')
    return result.filter(entry => entry.kind !== 'note')
  }, [result, filter])

  const submitNote = async (): Promise<void> => {
    if (!text.trim() || saving || readOnly) return
    setError('')
    try {
      await saveNote(id, text)
      onChanged()
    } catch (err) {
      setError(readableError(err))
    }
  }

  function addNote(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    void submitNote()
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      void submitNote()
    }
  }

  function actorName(entry: LogEntry): string {
    if (entry.kind === 'bot') return t('Bot 执行')
    if (entry.kind !== 'note') return t('自动记录')
    if (!entry.actorId) return t('工作日志')
    return actors.find(a => a.id === entry.actorId)?.displayName ?? (t('成员 #') + entry.actorId)
  }

  function nodeGlyph(entry: LogEntry) {
    if (entry.kind === 'bot') return <Bot aria-hidden="true" className="size-3" />
    if (entry.kind === 'note') {
      const name = entry.actorId ? actors.find(a => a.id === entry.actorId)?.displayName : undefined
      return name ? name.slice(0, 1) : <Clock3 aria-hidden="true" className="size-3" />
    }
    return <GitCommitHorizontal aria-hidden="true" className="size-3" />
  }

  return (
    <section aria-label={t('变更与日志')} className={styles.root}>
      <div className={styles.head}>
        <h2 className={styles.title}>
          {t('变更与日志')}
          <span className={styles.count}>{result?.length ?? '—'}</span>
        </h2>
        <div role="group" aria-label={t('筛选')} className={styles.filters}>
          {(['all', 'change', 'note'] as const).map(item => (
            <button key={item} type="button" className={styles.filterBtn}
              aria-pressed={filter === item} onClick={() => setFilter(item)}>
              {item === 'all' ? t('全部') : item === 'change' ? t('变更') : t('日志')}
            </button>
          ))}
        </div>
      </div>
      {!readOnly && (
        <form onSubmit={addNote} className="space-y-1">
          <div className={styles.composer}>
            <Textarea aria-label={t('日志内容')} placeholder={t('记一条工作日志…')} rows={1}
              className={styles.input} value={text} disabled={saving}
              onKeyDown={onComposerKeyDown} onChange={event => setNoteDraft(id, event.target.value)} />
            <Tip content={saving ? t('保存中') : t('记一条日志')}>
              <Button type="submit" size="icon-xs" variant={text.trim() ? 'default' : 'ghost'}
                aria-label={t('记一条日志')} className={styles.submitBtn} disabled={saving || !text.trim()}>
                <ArrowUp aria-hidden="true" className="size-3.5" />
              </Button>
            </Tip>
          </div>
          <ErrorLine message={error} />
        </form>
      )}
      {loadError && (
        <div className="space-y-2">
          <ErrorLine message={t('日志读取失败：{0}', loadError)} />
          <Button type="button" size="xs" variant="outline" onClick={retry}>{t('重试')}</Button>
        </div>
      )}
      {!result && !loadError ? (
        <ContentSkeleton label={t('正在读取日志…')} />
      ) : filtered && filtered.length > 0 ? (
        <ol className={styles.list}>
          {filtered.map(entry => (
            <li key={entry.id} className={styles.item}>
              <span className={styles.node} data-kind={entry.kind} aria-hidden="true">{nodeGlyph(entry)}</span>
              <div className={styles.body}>
                <div className={styles.meta}>
                  <span className={styles.actor}>{actorName(entry)}</span>
                  <time className={styles.time} dateTime={entry.createdAt}>{displayDate(entry.createdAt, 'time')}</time>
                </div>
                <p className={entry.kind === 'note' ? styles.quote : styles.text}>{entry.text}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : !loadError && (
        <p className={styles.empty}>{t('暂无日志记录')}</p>
      )}
    </section>
  )
}
