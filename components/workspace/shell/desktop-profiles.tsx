'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { useDocumentLocale } from '@/lib/i18n/use-locale'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Desk } from '@/lib/mygo'
import { desktopProfile, profileKey, legacyRosterKey, profileHint, startProfile, type ProfileList } from '@/lib/cloud/desktop-profile'
import { startupRead } from '@/lib/startup-read'
import { initialLocalTeam } from '@/lib/cloud/local-team-store'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LoadingSwap } from '../shared/loading-swap'
import { DashboardStartup } from '../dashboard/dashboard-loading'

export function DesktopProfiles({ children }: { children: ReactNode }) {
  useDocumentLocale()
  const [ready, setReady] = useState(false)
  const [list, setList] = useState<ProfileList>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const started = useRef(false)
  // Fast Refresh can preserve React state while replacing the module that holds
  // the native profile. Never let the desktop fall back to a web roster.
  const detached = ready && isDesktopRuntime() && !desktopProfile()

  async function choose(action: 'create' | 'open' | 'recover' | 'repair', key = '') {
    setBusy(true)
    setError('')
    try {
      const input = action === 'create' ? JSON.stringify(initialLocalTeam())
        : action === 'recover' ? profileHint('railmark.local-team.v1') ?? '' : key
      await startProfile(action, input)
      setReady(true)
    } catch (e) {
      setError(readableError(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (started.current && !detached) return
    started.current = true
    if (!isDesktopRuntime()) {
      setReady(true)
      return
    }
    if (detached) {
      setReady(false)
      setList(undefined)
      setError('')
    }
    void startupRead(() => Desk.profiles()).then(async raw => {
      const saved: ProfileList = JSON.parse(raw)
      if (saved.running) {
        await choose('open', saved.running)
        return
      }
      const selected = detached ? null : profileHint(profileKey)
      if (!saved.damaged) {
        if (selected && saved.choices.some(item => item.profile === selected && !item.recoverable)) await choose('open', selected)
        else if (!detached && !selected && !saved.choices.length && !saved.legacy && !profileHint(legacyRosterKey))
          await choose('create')
      }
      setList(saved)
    }).catch(e => setError(readableError(e)))
  }, [detached])

  // WorkspaceSession animates its own skeleton. Retiring both layers at once
  // would draw the static dashboard over the selected page during startup.
  if (ready && !detached) return children
  return <LoadingSwap page="startup" loading={detached || (!list && !error)} fallback={<DashboardStartup />}>
      <ScrollArea className="h-dvh bg-background" viewportProps={{ role: 'main', size: 0, className: 'grid p-4' }}>
        <Card className="m-auto w-full max-w-md gap-4 p-5">
          <h1 className="text-base font-semibold">{t('选择本地资料')}</h1>
          {error && <p role="alert" className="wrap-anywhere text-danger">{error}</p>}
          {list?.damaged && <>
            <p>{t('检测到本地登记文件损坏。可以将损坏的登记文件移入单独的备份目录，再检查可恢复的资料。工作区数据库会留在原处。')}</p>
            <Button disabled={busy} onClick={async () => {
              setBusy(true)
              try {
                await Desk.preserveDamagedCatalog()
                location.reload()
              } catch (e) { setError(readableError(e)); setBusy(false) }
            }}>{t('保留损坏文件并重新检查')}</Button>
          </>}
          {list && !list.damaged && <>
            <p className="text-sm text-muted">{t('请选择要打开的资料。新建空白资料会使用独立的工作区，已保存的需求和评论会留在原库中。')}</p>
            {list.choices.map(item => (
              <Button key={item.profile} variant="outline" className="h-auto min-h-10 flex-col items-start gap-1 py-2 text-left"
                disabled={busy || !item.profile} onClick={() => void choose(item.recoverable ? 'repair' : 'open', item.profile)}>
                <span className="max-w-full whitespace-normal wrap-anywhere">{item.recoverable && t('恢复登记 · ')}{item.names}</span>
                <span className="text-xs text-muted">{item.created.slice(0, 16).replace('T', ' ')} · {item.profile.slice(0, 8)}</span>
              </Button>
            ))}
            {list.legacy && <>
              <p className="text-sm">{t('检测到旧版数据库。恢复会复制原库，以库内成员为准。团队按原编号显示，不会导入浏览器中的邀请和工作流。')}</p>
              <Button disabled={busy} onClick={() => void choose('recover')}>{t('恢复旧版工作区')}</Button>
            </>}
            <Button variant="outline" disabled={busy} onClick={() => void choose('create')}>{t('新建空白资料')}</Button>
          </>}
          {error && <Button variant="ghost" onClick={() => location.reload()}>{t('重新检查')}</Button>}
        </Card>
      </ScrollArea>
  </LoadingSwap>
}

export function ProfileSwitch() {
  const [requested, setRequested] = useState(false)
  if (!isDesktopRuntime()) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="xs" className="rounded-full" disabled={requested} onClick={() => {
        localStorage.removeItem(profileKey)
        setRequested(true)
      }}>{t('下次启动时选择本地资料')}</Button>
      {requested && <span role="status" className="text-xs text-muted">{t('请保存工作并完全退出，再打开 Railmark。')}</span>}
    </div>
  )
}
