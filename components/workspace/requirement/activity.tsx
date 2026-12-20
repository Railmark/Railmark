'use client'

import { ContentSkeleton } from '../../ui/content-skeleton'
import { t } from '../../../lib/i18n'
import { Clock3, MessageSquarePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { CLOUD_LOGS_EVENT } from '../../../lib/cloud/use-cloud-realtime'
import type { LogEntry } from '../../../lib/mygo'
import { readableError } from '../../../lib/utils'
import { useNoteDrafts } from '../../../lib/note-drafts'
import { WorkspaceAdapter } from '../../../lib/workspace-adapter'
import { displayDate } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card'
import { Separator } from '../../ui/separator'
import { ErrorLine } from '../../ui/form-parts'
import { Textarea } from '../../ui/textarea'

export function Activity({ id, updatedAt, onChanged }: { id: number, updatedAt: string, onChanged: () => void }) {
  const text = useNoteDrafts(state => state.noteDrafts[id] ?? '')
  const setNoteDraft = useNoteDrafts(state => state.setNoteDraft)
  const saving = useNoteDrafts(state => state.savingNotes.has(id))
  const saveNote = useNoteDrafts(state => state.saveNote)
  const [error, setError] = useState('')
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

  async function addNote(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!text.trim() || saving) return
    setError('')
    try {
      await saveNote(id, text)
      onChanged()
    } catch (error) {
      setError(readableError(error))
    }
  }

  return (
    <Card variant="transparent" className="p-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5" role="heading" aria-level={2}>
          <Clock3 aria-hidden="true" className="size-4 shrink-0" />{t('修改日志')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={addNote} className="space-y-2">
          <Textarea aria-label={t('日志内容')} placeholder={t('记录这次改动或联调进展…')} rows={3} value={text}
            className="w-full resize-none" disabled={saving} onChange={event => setNoteDraft(id, event.target.value)} />
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant={text.trim() ? 'secondary' : 'outline'} disabled={saving || !text.trim()}>
              <MessageSquarePlus />{saving ? t('保存中') : t('记一条日志')}
            </Button>
          </div>
          <ErrorLine message={error} />
        </form>
        <Separator className="my-2.5" />
        {loadError && (
          <div className="mb-2 space-y-2">
            <ErrorLine message={t('日志读取失败：{0}', loadError)} />
            <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('重试')}</Button>
          </div>
        )}
        <ol className="divide-y">
          {result?.map(entry => (
            <li key={entry.id} className="py-2 first:pt-0 last:pb-0">
              <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                <span>{entry.kind === 'bot' ? t('Bot 执行') : entry.kind === 'note' ? t('工作日志') : t('自动记录')}</span>
                {entry.kind === 'note' && <span>{entry.actorId ? t('成员 #') + entry.actorId : t('历史记录 · 作者未知')}</span>}
                <time dateTime={entry.createdAt}>{displayDate(entry.createdAt, 'time')}</time>
              </div>
              <p className="rm-prose text-sm leading-relaxed whitespace-pre-wrap">{entry.text}</p>
            </li>
          ))}
          {!result && !loadError && <li><ContentSkeleton label={t('正在读取日志…')} /></li>}
          {result?.length === 0 && <li className="py-6 text-center text-xs text-muted">{t('暂无日志记录')}</li>}
        </ol>
      </CardContent>
    </Card>
  )
}
