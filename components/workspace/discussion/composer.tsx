import { Send } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { commentKey, type Message } from '../../../lib/discussion/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Textarea } from '../../ui/textarea'
import type { Thread } from './use-discussion'
import styles from './discussion.module.scss'

function load(key:string):Message {
  const saved = sessionStorage.getItem(key)
  return saved ? JSON.parse(saved) : { id:crypto.randomUUID(),body:'' }
}

export function Composer({thread}:{thread:Thread}) {
  const cloud = useTeamStore(s => s.teams.some(t=>t.id===s.activeTeamId && t.source==='cloud'))
  const key = commentKey(thread.id)+':draft'
  const [draft,setDraft] = useState(()=>load(key))
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const saving = useRef(false)
  function change(body:string) {
    const message = { id:crypto.randomUUID(),body }
    setDraft(message)
    setError('')
    if (body) sessionStorage.setItem(key, JSON.stringify(message))
    else sessionStorage.removeItem(key)
  }
  async function send() {
    if (!draft.body.trim() || saving.current) return
    saving.current=true
    setBusy(true)
    try {
      await thread.send(draft)
      if (load(key).id === draft.id) change('')
    } catch(e) { setError(readableError(e)) }
    finally { saving.current=false; setBusy(false) }
  }
  return <form className={styles.composer} onSubmit={e=>{e.preventDefault(); void send()}}>
    <Textarea aria-label="评论内容" placeholder="写下你的评论…" rows={2} maxLength={8000}
      value={draft.body} disabled={busy} onChange={e=>change(e.target.value)}
      onKeyDown={e=>{ if ((e.ctrlKey||e.metaKey) && e.key==='Enter' && !e.nativeEvent.isComposing) {
        e.preventDefault(); void send()
      }}} />
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {!cloud && <span>本地记录</span>}
      {draft.body && !busy && <span>草稿已保留在此标签页</span>}
      <Button type="submit" className="ms-auto" size="sm" isPending={busy} disabled={busy||!draft.body.trim()}>
        <Send />{error?'重试发送':'发送评论'}
      </Button>
    </div>
  </form>
}
