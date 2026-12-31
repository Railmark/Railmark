'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { useDesktopNotifications } from '@/lib/inbox/desktop'
import type { InboxFilter, InboxItem, InboxSource } from '@/lib/inbox/types'
import { usePersonalInbox } from './use-personal-inbox'

type Filter = { state: InboxFilter; source: InboxSource | 'all' }
type InboxContext = ReturnType<typeof usePersonalInbox> & {
  filter: Filter
  setFilter: (value: Filter) => void
  open: () => void
  visit: (row: InboxItem) => void
}
type OpenTarget = (row: InboxItem, located: () => void, error: (message: string) => void) => void
const Context = createContext<InboxContext | null>(null)
export const usePersonalMessages = () => useContext(Context)
const initial: Filter = { state: 'all', source: 'all' }

export function InboxProvider({ children, blocked, show, navigate }: {
  children: ReactNode
  blocked: boolean
  show: () => void
  navigate: OpenTarget
}) {
  const inbox = usePersonalInbox()
  const { items, identity, ready, preferencesKey } = inbox
  const [filter, setFilter] = useState(initial)
  const [problem, setProblem] = useState('')
  const [deferred, defer] = useState<{ id?: string }>()
  const active = useRef(identity)
  active.current = identity
  useEffect(() => {
    setFilter(initial)
    setProblem('')
    defer(undefined)
  }, [identity])

  function open() {
    setProblem('')
    defer(undefined)
    show()
  }
  function visit(row: InboxItem) {
    setProblem('')
    navigate(row, () => {
      if (active.current === identity && row.unread) void inbox.mark([row])
    }, message => {
      if (active.current === identity) setProblem(message)
    })
  }
  function onOpen(id?: string) {
    if (blocked || document.querySelector('[data-workspace-dirty="true"],[role="dialog"][aria-modal="true"]')) {
      defer({ id })
      return
    }
    defer(undefined)
    if (id === undefined) {
      setFilter({ ...initial, state: 'unread' })
      open()
      return
    }
    const row = items.find(item => item.id === id)
    if (row) visit(row)
    else {
      open()
      setProblem(t('无法打开这条提醒，请返回收件箱查看。'))
    }
  }
  useDesktopNotifications({ items, ready, loading: inbox.loading, preferencesKey, onOpen })
  return <Context.Provider value={{ ...inbox, filter, setFilter, open, visit }}>
    {children}
    {(problem || deferred || inbox.failed.length > 0) && <div role="alert"
      className="fixed inset-x-3 bottom-4 z-50 mx-auto flex w-fit max-w-[95vw] flex-wrap items-center gap-2 rounded-lg border border-separator bg-surface p-3 text-sm shadow-md">
      {deferred ? <>
        {t('请先完成当前编辑，再打开通知。')}
        <Button size="xs" disabled={blocked} onClick={() => onOpen(deferred.id)}>{t('继续查看')}</Button>
      </> : problem || <>
        {t('还有 {0} 条未能标为已读', inbox.failed.length)}
        <Button size="xs" disabled={!!inbox.saving}
          onClick={() => void inbox.mark(inbox.failed)}>{t('仅重试失败项')}</Button>
      </>}
      <Button size="xs" variant="ghost" onClick={() => {
        defer(undefined)
        setProblem('')
        inbox.clearFailures()
      }}>{t('关闭')}</Button>
    </div>}
  </Context.Provider>
}
