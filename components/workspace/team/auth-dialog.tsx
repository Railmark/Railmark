'use client'

import { ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { GitBranch, Globe, LogOut, Mail } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { signInWithEmail, signInWithOAuth, signOutCloud, signUpWithEmail } from '@/lib/cloud/supabase-client'
import { useTeamStore } from '@/lib/cloud/team-store'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export function AuthDialog({ open, onClose }: { open: boolean, onClose: () => void }) {
  const { cloudConfigured, user, bootstrap } = useTeamStore()
  const [tab, setTab] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function submitEmail(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (tab === 'login') {
        await signInWithEmail(email.trim(), password)
        await bootstrap()
        onClose()
      } else {
        const res = await signUpWithEmail(email.trim(), password, name)
        if (res.needsConfirmation) {
          setNotice(t('注册成功，请查收确认邮件后再登录。'))
        } else {
          await bootstrap()
          onClose()
        }
      }
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  async function oauth(provider: 'github' | 'google'): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await signInWithOAuth(provider)
    } catch (problem) {
      setError(readableError(problem))
      setBusy(false)
    }
  }

  async function logout(): Promise<void> {
    setBusy(true)
    try {
      await signOutCloud()
      await bootstrap()
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('云端团队账号')}</DialogTitle>
          <DialogDescription>{t('支持邮箱、GitHub 与 Google 登录，接入 Supabase 团队工作区。')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {!cloudConfigured ? (
            <Card variant="secondary" className="gap-2 p-4 shadow-none">
              <p className="text-sm font-medium">{t('当前为本地团队预览模式')}</p>
              <p className="text-xs leading-relaxed text-muted">
                {t('小团队、成员与占位指派、Bot 机器和编排流配置已可完整使用（保存在本机）。\n                在')} <code className="font-mono text-foreground">.env.local</code> {t('或 Vercel 中配置以下两个环境变量后即可切换到云端协同与三端登录：')}
              </p>
              <ScrollViewport orientation="horizontal" tabIndex={0} className="rounded-xl border border-border bg-surface">
                <pre className="p-2.5 font-mono text-xs">{`NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`}</pre>
              </ScrollViewport>
            </Card>
          ) : user ? (
            <Card variant="default" className="gap-3 border border-border p-4 shadow-none">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">{user.name}</p>
                <p className="font-mono text-xs text-muted">{user.email}</p>
              </div>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void logout()}>
                {busy ? <Spinner /> : <LogOut aria-hidden="true" />}{t('退出云端账号')}
              </Button>
            </Card>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => void oauth('github')}>
                  <GitBranch aria-hidden="true" />{t('GitHub 登录')}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void oauth('google')}>
                  <Globe aria-hidden="true" />{t('Google 登录')}
                </Button>
              </div>
              <Tabs value={tab} onValueChange={v => { setTab(v as 'login' | 'register'); setError(''); setNotice('') }}>
                <TabsList aria-label={t('账号操作')} className="w-full">
                  <TabsTrigger value="login">{t('邮箱登录')}</TabsTrigger>
                  <TabsTrigger value="register">{t('邮箱注册')}</TabsTrigger>
                </TabsList>
                <TabsContent value="login" className="pt-3">
                  <form onSubmit={e => void submitEmail(e)} className="space-y-3">
                    <Field id="auth-login-email" label={t('邮箱')} required>
                      <Input id="auth-login-email" type="email" required placeholder="you@company.com"
                        value={email} onChange={e => setEmail(e.target.value)} />
                    </Field>
                    <Field id="auth-login-pass" label={t('密码')} required>
                      <Input id="auth-login-pass" type="password" required placeholder={t('输入密码')}
                        value={password} onChange={e => setPassword(e.target.value)} />
                    </Field>
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? <Spinner /> : <Mail aria-hidden="true" />}{t('登录团队空间')}
                    </Button>
                  </form>
                </TabsContent>
                <TabsContent value="register" className="pt-3">
                  <form onSubmit={e => void submitEmail(e)} className="space-y-3">
                    <Field id="auth-reg-name" label={t('显示名称')} required>
                      <Input id="auth-reg-name" required placeholder={t('例如 张三')}
                        value={name} onChange={e => setName(e.target.value)} />
                    </Field>
                    <Field id="auth-reg-email" label={t('邮箱')} required>
                      <Input id="auth-reg-email" type="email" required placeholder="you@company.com"
                        value={email} onChange={e => setEmail(e.target.value)} />
                    </Field>
                    <Field id="auth-reg-pass" label={t('密码（至少 6 位）')} required>
                      <Input id="auth-reg-pass" type="password" minLength={6} required placeholder={t('设置登录密码')}
                        value={password} onChange={e => setPassword(e.target.value)} />
                    </Field>
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? <Spinner /> : <Mail aria-hidden="true" />}{t('注册并登录')}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
              {notice && <p role="status" className="text-xs text-success">{notice}</p>}
            </div>
          )}
          <ErrorLine message={error} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
