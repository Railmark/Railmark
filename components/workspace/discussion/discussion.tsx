import { ArrowUp, MessagesSquare } from 'lucide-react'
import { Button } from '../../ui/button'
import { Composer } from './composer'
import { locate, type Thread } from './use-discussion'
import styles from './discussion.module.scss'

export function Jump({thread}:{thread:Thread}) {
  return <Button type="button" size="sm" variant="outline" className={styles.jump} onClick={()=>locate()}>
    <MessagesSquare />讨论 {thread.error?'—':thread.rows.length}
  </Button>
}

export function Discussion({thread,frozen}:{thread:Thread;frozen:boolean}) {
  const {rows,error,retry} = thread
  return <section id="discussion" tabIndex={-1} aria-label="讨论" className={styles.section}>
    <div className="flex items-center gap-2 border-b border-separator pb-2">
      <MessagesSquare className="size-4 text-muted" /><h2 className="text-sm font-semibold">讨论</h2>
      <span className="text-xs text-muted">{rows.length}</span>
      <Button type="button" className="ms-auto" variant="ghost" size="xs" onClick={()=>locate('requirement-detail-title')}>
        <ArrowUp />回到需求
      </Button>
    </div>
    {error ? <p role="alert" className="text-xs text-danger">{error} <Button size="xs" onClick={retry}>重新读取</Button></p>
      : !rows.length && <p className="py-4 text-sm text-muted">暂无评论</p>}
    {rows.map(row=><article key={row.id} id={row.id} tabIndex={-1} className={styles.row}>
      <span aria-hidden className={styles.avatar}>{row.authorName.slice(0,1)}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <strong className="text-foreground">{row.authorName}</strong>
          {!!row.authorId && <span>#{row.authorId}</span>}
          <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'})}</time>
        </div>
        <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap">{row.body}</p>
      </div>
    </article>)}
    {frozen ? <p className="py-3 text-xs text-muted">讨论已冻结，仍可查看历史评论。</p> : <Composer thread={thread}/>}
  </section>
}
