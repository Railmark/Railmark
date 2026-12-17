import { useEffect, useRef, useState } from 'react'
import { WorkspaceAdapter as api } from '../../../lib/workspace-adapter'
import { readableError } from '../../../lib/utils'
import { commentKey, type Comment, type Message } from '../../../lib/discussion/types'

export function locate(id = 'discussion') {
  const el = document.getElementById(id)
  if (!el) return false
  el.focus({preventScroll:true})
  el.scrollIntoView({block:'center'})
  return true
}

export function useDiscussion(id: number) {
  const [rows, setRows] = useState<Comment[]>([])
  const [error,setError] = useState('')
  const [attempt, retry] = useState(0)
  const sequence = useRef(0)
  useEffect(() => {
    function read() {
      const n = ++sequence.current
      api.comments(id).then(next => {
        if (sequence.current !== n) return
        setRows(next)
        setError('')
      }).catch(e => {
        if (sequence.current !== n) return
        setRows([])
        setError(readableError(e))
      })
    }
    read()
    const storage = (e:StorageEvent) => { if (e.key === commentKey(id)) read() }
    window.addEventListener('storage',storage)
    window.addEventListener('online',read)
    return () => {
      sequence.current++
      window.removeEventListener('storage',storage)
      window.removeEventListener('online',read)
    }
  },[id,attempt])
  async function send(message:Message) {
    const next = await api.postComment(id,message)
    sequence.current++
    setRows(next)
    setError('')
    requestAnimationFrame(() => locate(message.id))
  }
  return {id,rows,error,retry:()=>retry(n=>n+1),send}
}
export type Thread = ReturnType<typeof useDiscussion>
