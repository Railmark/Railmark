import { useContext, useState } from 'react'
import { Check, CornerLeftUp, RotateCcw } from 'lucide-react'
import { appLocale, t } from '@/lib/i18n'
import type { Comment } from '@/lib/discussion/types'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PassageChoices } from './choices'
import { FollowCitation } from './sources'
import type { Thread } from './use-discussion'
import styles from './discussion.module.scss'

export function Original({ thread, row }: { thread: Thread, row: Comment }) {
  const follow = useContext(FollowCitation)
  const [expanded, setExpanded] = useState(false)
  const hits = thread.locations.get(row.id)
  if (!row.anchor?.length) return null
  const missing = hits?.filter(hit => hit.current == null).length ?? 0
  const changed = hits?.some(hit => hit.part.text !== hit.current)
  const canJump = hits?.some(hit => hit.range)
  return <div className={styles.source}>
    <div className="flex flex-wrap items-center gap-x-2">
      {canJump && <button type="button" className={styles.link}
        onClick={() => follow(() => thread.reveal(row.id))}><CornerLeftUp className="inline size-3" aria-hidden /> {t('定位原文')}</button>}
      {canJump && <PassageChoices thread={thread} id={row.id} />}
      {changed && <span className="text-muted">{missing === hits?.length ? t('原文已删除或无法定位') :
        missing ? t('部分原文无法定位') : t('原文已修改')}</span>}
      {(row.anchor.length > 1 || row.anchor[0].text.length > 56 || changed) &&
        <button type="button" className={styles.link} onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? t('收起') : changed && canJump ? t('对比原文') : t('展开引用')}
        </button>}
    </div>
    {expanded && changed && canJump && <strong>{t('评论时')}</strong>}
    <p className={expanded ? '' : 'line-clamp-2'}>{row.anchor.map(part => part.text).join('\n')}</p>
    {expanded && changed && canJump && <>
      <strong>{t('当前内容')}</strong>
      <p>{hits?.map(hit => hit.current ?? t('（无法定位）')).join('\n')}</p>
    </>}
  </div>
}

export function Resolution({ thread, row }: { thread: Thread, row: Comment }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const done = !!row.resolvedAt
  const last = row.resolutions?.at(-1)
  async function toggle() {
    setError('')
    setBusy(true)
    try { await thread.resolve(row.id, !done) }
    catch (e) { setError(readableError(e)) }
    finally { setBusy(false) }
  }
  return <>
    {last && <span className="text-[11px] text-muted">
      {last.by} · {last.resolved ? t('已解决') : t('已重新打开')} · {new Date(last.at).toLocaleDateString(appLocale)}
    </span>}
    {row.canResolve && <Button variant="ghost" type="button" size="xs" className="ms-auto"
      aria-label={done ? t('重新打开讨论') : t('解决讨论')} isPending={busy} disabled={busy} onClick={toggle}>
      {done ? <RotateCcw aria-hidden /> : <Check aria-hidden />}{done ? t('重新打开') : t('解决')}
    </Button>}
    {error && <p role="alert" className="basis-full text-xs text-danger">{error}</p>}
  </>
}
