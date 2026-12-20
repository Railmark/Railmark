'use client'

import { t } from '../../../lib/i18n'
import { MailCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { capturePendingInviteFromUrl, clearPendingInvite } from '../../../lib/cloud/invite-session'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { Spinner } from '../../ui/spinner'
import { AuthDialog } from './auth-dialog'

export function InviteClaimDialog({ onJoined }: { onJoined: () => void }) {
  const { cloudConfigured, user, acceptInviteToken } = useTeamStore()
  const [token, setToken] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [authOpen, setAuthOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const captured = capturePendingInviteFromUrl()
    if (captured) setToken(captured)
  }, [])

  useEffect(() => {
    if (user?.name && !displayName) setDisplayName(user.name)
  }, [user?.name, displayName])

  function dismiss(): void {
    if (busy) return
    clearPendingInvite()
    setToken('')
    setError('')
  }

  async function accept(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!token || busy) return
    setBusy(true)
    setError('')
    try {
      await acceptInviteToken(token, displayName.trim() || user?.name || '')
      clearPendingInvite()
      setToken('')
      onJoined()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  const open = Boolean(token)

  return (
    <>
      <Dialog open={open && !authOpen} onOpenChange={next => { if (!next && !busy) dismiss() }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MailCheck aria-hidden="true" className="size-4 text-accent" />
              {t('收到团队邀请')}
            </DialogTitle>
            <DialogDescription>
              {t('验证团队邀请链接并绑定你的工作区身份与所属小团队。')}
            </DialogDescription>
          </DialogHeader>
          {!cloudConfigured ? (
            <>
              <DialogBody className="space-y-3">
                <Card variant="secondary" className="gap-2 p-4 shadow-none">
                  <p className="text-sm font-medium">{t('尚未启用云端协同环境')}</p>
                  <p className="text-xs leading-relaxed text-muted">
                    {t('邀请链接需要在配置 Supabase 环境变量（')}<code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_URL</code> {t('与')} <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>{t('）的部署或本地环境中认领。')}
                  </p>
                </Card>
              </DialogBody>
              <DialogFooter>
                <Button type="button" onClick={dismiss}>{t('关闭')}</Button>
              </DialogFooter>
            </>
          ) : !user ? (
            <>
              <DialogBody className="space-y-3">
                <Card variant="secondary" className="gap-2 p-4 shadow-none">
                  <p className="text-sm font-medium">{t('请先登录云端账号')}</p>
                  <p className="text-xs leading-relaxed text-muted">
                    {t('支持邮箱、GitHub 或 Google 登录。完成登录后会自动回到此窗口，继续认领邀请（即使 OAuth 跳转也不会丢失邀请凭证）。')}
                  </p>
                </Card>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={dismiss}>{t('忽略')}</Button>
                <Button type="button" onClick={() => setAuthOpen(true)}>{t('去登录 / 注册')}</Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={e => void accept(e)}>
              <DialogBody className="space-y-3">
                <Card variant="secondary" className="gap-1 p-3 shadow-none">
                  <p className="text-xs text-muted">{t('当前登录账号')}</p>
                  <p className="font-mono text-xs text-foreground">{user.email || user.name}</p>
                </Card>
                <Field id="invite-claim-name" label={t('团队内显示名称')} description={t('若管理员已为你创建占位成员，认领后将自动绑定该名字或使用此名称。')}>
                  <Input id="invite-claim-name" placeholder={t('例如 张三')} value={displayName}
                    onChange={e => setDisplayName(e.target.value)} />
                </Field>
                <ErrorLine message={error} />
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>{t('忽略')}</Button>
                <Button type="submit" disabled={busy}>
                  {busy && <Spinner />}{t('接受邀请并加入')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AuthDialog open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  )
}
