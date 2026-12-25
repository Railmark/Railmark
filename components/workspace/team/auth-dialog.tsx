'use client'

import { Eye, EyeOff, LogOut, Mail } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { signInWithEmail, signInWithOAuth, signOutCloud, signUpWithEmail } from '@/lib/cloud/supabase-client'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  )
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84Z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z" />
    </svg>
  )
}

function PasswordInput({ id, inputRef, value, placeholder, minLength, show, onToggle, onChange }: {
  id: string; inputRef?: React.RefObject<HTMLInputElement | null>; value: string; placeholder: string; minLength?: number; show: boolean
  onToggle: () => void; onChange: (val: string) => void
}) {
  return (
    <div className="relative flex items-center">
      <Input ref={inputRef} id={id} type={show ? 'text' : 'password'} minLength={minLength} required
        placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} className="w-full pe-9" />
      <button type="button" aria-label={show ? t('隐藏密码') : t('显示密码')} onClick={onToggle}
        className="absolute end-1.5 inline-grid size-7 place-items-center rounded-full text-muted transition-colors hover:bg-[var(--surface-row-hover)] hover:text-foreground">
        {show ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
      </button>
    </div>
  )
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function AuthDialog({ open, onClose }: { open: boolean, onClose: () => void }) {
  const { cloudConfigured, user, bootstrap } = useTeamStore()
  const [tab, setTab] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [busy, setBusy] = useState(false)
  const [busyProvider, setBusyProvider] = useState<'github' | 'google' | null>(null)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string }>({})
  const [notice, setNotice] = useState('')
  const loginEmailRef = useRef<HTMLInputElement>(null)
  const loginPassRef = useRef<HTMLInputElement>(null)
  const regNameRef = useRef<HTMLInputElement>(null)
  const regEmailRef = useRef<HTMLInputElement>(null)
  const regPassRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) { setBusy(false); setBusyProvider(null); return }
    const onFocus = () => {
      if (busyProvider) { setBusy(false); setBusyProvider(null) }
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [open, busyProvider])

  function focusField(ref: React.RefObject<HTMLInputElement | null>) {
    requestAnimationFrame(() => ref.current?.focus())
  }

  function clearFieldError(field: 'name' | 'email' | 'password') {
    setFieldErrors(prev => (prev[field] ? { ...prev, [field]: undefined } : prev))
    if (error) setError('')
  }

  async function submitEmail(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy) return
    const trimmedEmail = email.trim()
    setNotice('')
    setError('')
    const nextErrors: { name?: string; email?: string; password?: string } = {}
    let firstRef: React.RefObject<HTMLInputElement | null> | null = null
    if (tab === 'register' && !name.trim()) {
      nextErrors.name = t('请输入显示名称')
      firstRef = firstRef ?? regNameRef
    }
    if (!trimmedEmail) {
      nextErrors.email = t('请输入邮箱地址')
      firstRef = firstRef ?? (tab === 'login' ? loginEmailRef : regEmailRef)
    } else if (!EMAIL_RE.test(trimmedEmail)) {
      nextErrors.email = t('请输入有效的邮箱地址')
      firstRef = firstRef ?? (tab === 'login' ? loginEmailRef : regEmailRef)
    }
    if (!password) {
      nextErrors.password = t('请输入登录密码')
      firstRef = firstRef ?? (tab === 'login' ? loginPassRef : regPassRef)
    } else if (tab === 'register' && password.length < 6) {
      nextErrors.password = t('密码至少需要 6 位')
      firstRef = firstRef ?? regPassRef
    }
    setFieldErrors(nextErrors)
    if (firstRef) { focusField(firstRef); return }
    setBusy(true)
    try {
      if (tab === 'login') {
        await signInWithEmail(trimmedEmail, password)
        await bootstrap()
        onClose()
      } else {
        const res = await signUpWithEmail(trimmedEmail, password, name)
        if (res.needsConfirmation) setNotice(t('注册成功，请查收确认邮件后再登录。'))
        else { await bootstrap(); onClose() }
      }
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  async function oauth(provider: 'github' | 'google'): Promise<void> {
    if (busy) return
    setBusy(true); setBusyProvider(provider)
    setError('')
    try {
      await signInWithOAuth(provider)
    } catch (problem) {
      setError(readableError(problem))
      setBusy(false); setBusyProvider(null)
    }
  }

  async function logout(): Promise<void> {
    setBusy(true)
    try { await signOutCloud(); await bootstrap(); onClose() } catch (problem) { setError(readableError(problem)) } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && (!busy || busyProvider)) { setBusy(false); setBusyProvider(null); onClose() } }}>
      <DialogContent className="sm:max-w-md opacity-100" style={{ backgroundColor: 'var(--overlay)' }}>
        <DialogHeader>
          <DialogTitle>{t('云端团队账号')}</DialogTitle>
          <DialogDescription>{t('支持邮箱、GitHub 与 Google 登录云端团队工作区，实时同步需求与编排状态。')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {!cloudConfigured ? (
            <Card variant="secondary" className="gap-2 p-4 shadow-none">
              <p className="text-sm font-medium">{t('当前为本地团队预览模式')}</p>
              <p className="text-xs leading-relaxed text-muted">
                {t('小团队、成员与占位指派、Bot 机器和编排流配置已可完整使用（保存在本机）。在')} <code className="font-mono text-foreground">.env.local</code> {t('或 Vercel 中配置以下两个环境变量后即可切换到云端协同与三端登录：')}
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
              <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={busy} onClick={() => void logout()}>
                {busy ? <Spinner /> : <LogOut aria-hidden="true" />}{t('退出云端账号')}
              </Button>
            </Card>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <Button type="button" variant="outline" className="w-full justify-center rounded-full" disabled={busy} onClick={() => void oauth('github')}>
                  {busyProvider === 'github' ? <Spinner /> : <GithubMark />}<span>{t('GitHub 登录')}</span>
                </Button>
                <Button type="button" variant="outline" className="w-full justify-center rounded-full" disabled={busy} onClick={() => void oauth('google')}>
                  {busyProvider === 'google' ? <Spinner /> : <GoogleMark />}<span>{t('Google 登录')}</span>
                </Button>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="h-px flex-1 bg-border" aria-hidden="true" />
                <span className="whitespace-nowrap">{t('或使用邮箱账号')}</span>
                <span className="h-px flex-1 bg-border" aria-hidden="true" />
              </div>
              <Tabs value={tab} onValueChange={v => { setTab(v as 'login' | 'register'); setError(''); setFieldErrors({}); setNotice('') }}>
                <TabsList aria-label={t('账号操作')} className="grid w-full grid-cols-2 rounded-full p-1">
                  <TabsTrigger value="login" className="w-full flex-1 justify-center rounded-full whitespace-nowrap">{t('邮箱登录')}</TabsTrigger>
                  <TabsTrigger value="register" className="w-full flex-1 justify-center rounded-full whitespace-nowrap">{t('邮箱注册')}</TabsTrigger>
                </TabsList>
                <TabsContent value="login" className="pt-3">
                  <form noValidate onSubmit={e => void submitEmail(e)} className="space-y-3">
                    <Field id="auth-login-email" label={t('邮箱')} required>
                      <Input ref={loginEmailRef} id="auth-login-email" type="email" required placeholder="you@company.com"
                        aria-invalid={Boolean(fieldErrors.email) || undefined}
                        value={email} onChange={e => { setEmail(e.target.value); clearFieldError('email') }} />
                      {fieldErrors.email && <p role="alert" className="mt-1 text-xs text-danger">{fieldErrors.email}</p>}
                    </Field>
                    <Field id="auth-login-pass" label={t('密码')} required>
                      <PasswordInput id="auth-login-pass" inputRef={loginPassRef} value={password} placeholder={t('输入密码')}
                        show={showPass} onToggle={() => setShowPass(v => !v)} onChange={val => { setPassword(val); clearFieldError('password') }} />
                      {fieldErrors.password && <p role="alert" className="mt-1 text-xs text-danger">{fieldErrors.password}</p>}
                    </Field>
                    <Button type="submit" className="w-full rounded-full" disabled={busy}>
                      {busy && !busyProvider ? <Spinner /> : <Mail aria-hidden="true" />}{t('登录团队空间')}
                    </Button>
                  </form>
                </TabsContent>
                <TabsContent value="register" className="pt-3">
                  <form noValidate onSubmit={e => void submitEmail(e)} className="space-y-3">
                    <Field id="auth-reg-name" label={t('显示名称')} required>
                      <Input ref={regNameRef} id="auth-reg-name" required placeholder={t('例如 张三')}
                        aria-invalid={Boolean(fieldErrors.name) || undefined}
                        value={name} onChange={e => { setName(e.target.value); clearFieldError('name') }} />
                      {fieldErrors.name && <p role="alert" className="mt-1 text-xs text-danger">{fieldErrors.name}</p>}
                    </Field>
                    <Field id="auth-reg-email" label={t('邮箱')} required>
                      <Input ref={regEmailRef} id="auth-reg-email" type="email" required placeholder="you@company.com"
                        aria-invalid={Boolean(fieldErrors.email) || undefined}
                        value={email} onChange={e => { setEmail(e.target.value); clearFieldError('email') }} />
                      {fieldErrors.email && <p role="alert" className="mt-1 text-xs text-danger">{fieldErrors.email}</p>}
                    </Field>
                    <Field id="auth-reg-pass" label={t('密码（至少 6 位）')} required>
                      <PasswordInput id="auth-reg-pass" inputRef={regPassRef} value={password} placeholder={t('设置登录密码')}
                        minLength={6} show={showPass} onToggle={() => setShowPass(v => !v)} onChange={val => { setPassword(val); clearFieldError('password') }} />
                      {fieldErrors.password && <p role="alert" className="mt-1 text-xs text-danger">{fieldErrors.password}</p>}
                    </Field>
                    <Button type="submit" className="w-full rounded-full" disabled={busy}>
                      {busy && !busyProvider ? <Spinner /> : <Mail aria-hidden="true" />}{t('注册并登录')}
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
