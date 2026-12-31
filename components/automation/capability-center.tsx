'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowRight, Plus, RefreshCw } from 'lucide-react'
import {
  capabilityCenter, type CapabilityBinding, type CenterRequest, type CenterSnapshot,
} from '@/lib/capabilities/client'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { generation, subscribeScope } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import { Button } from '../ui/button'
import { ErrorLine } from '../ui/form-parts'
import { BindingEditor, type TargetAction } from './capability-bindings'
import { CapabilityCompare } from './capability-compare'
import { bindingOptions, capabilityName, environments, providerName, statusName } from './capability-options'

const panel = 'min-w-0 space-y-3 rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] p-4'
const row = 'flex flex-wrap items-center justify-between gap-3 py-2'
const small = 'text-xs leading-relaxed text-muted wrap-anywhere'

function AvailableTools({ snapshot, onBrowser, desktop }: {
  snapshot?: CenterSnapshot
  desktop: boolean
  onBrowser: () => void
}) {
  const groups = [
    { name: t('网页读取与操作'), ids: ['ego', 'playwright'] },
    { name: t('数据库只读'), ids: ['sqlite', 'mysql', 'postgres'] },
    { name: t('桌面窗口'), ids: ['cua-driver'] },
  ]
  return <section className={panel} aria-label={t('本机工具')}>
    <h3 className="text-sm font-semibold">{t('本机工具')}</h3>
    <ul className="divide-y divide-separator">
      {groups.map(group => <li key={group.ids[0]} className={row}>
        <div>
          <h4 className="text-sm font-medium">{group.name}</h4>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {group.ids.map(id => {
              const provider = snapshot?.providers.find(p => p.id === id)
              return <span key={id} className={small}>{providerName(id)}
                {desktop && snapshot && <> · {provider?.available ? t('已检测到') : t('不可用')}</>}
              </span>
            })}
          </div>
        </div>
        {group.ids[0] === 'ego' && <Button type="button" variant="ghost" size="xs" onClick={onBrowser}>
          {t('网页读取设置')}<ArrowRight aria-hidden="true" />
        </Button>}
      </li>)}
      <li className="py-2">
        <h4 className="text-sm font-medium">{t('项目仓库')}</h4>
        <p className={small}>{t('从「本地项目」管理仓库。读取和修改沿用项目及交付副本权限。')}</p>
      </li>
      <li className="py-2">
        <h4 className="text-sm font-medium">MCP</h4>
        <p className={small}>{t('仅使用经过审核的本机工具映射，不能直接执行自定义服务命令。')}</p>
      </li>
    </ul>
    {desktop && <details className={small}>
      <summary className="cursor-pointer">{t('本机工具要求')}</summary>
      <p className="mt-2">{t('受控网页交互需要 Node.js、Chrome 或 Edge，以及 Playwright 1.65.2。可将 RAILMARK_PLAYWRIGHT_DIR 指向对应模块目录。')}</p>
      <p>{t('窗口观察使用 Cua Driver 0.73.7。验证时会检查受限模式和辅助功能权限。')}</p>
      <p>{t('检测到数据库驱动后，仍需绑定具体数据库并验证只读权限。')}</p>
    </details>}
  </section>
}

function ScopePanel({ desktop, onBrowser }: { desktop: boolean; onBrowser: () => void }) {
  const [snapshot, setSnapshot] = useState<CenterSnapshot>()
  const [editor, edit] = useState<{ action: TargetAction; target?: CapabilityBinding }>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const lock = useRef(false)
  const team = useTeamStore(s => s.teams.find(item => item.id === s.activeTeamId))

  const submit = useCallback(async (request: CenterRequest) => {
    if (lock.current) throw Error(t('请等待上一项操作完成。'))
    lock.current = true
    setPending(true)
    setNotice('')
    setError('')
    try {
      const next = await capabilityCenter(request)
      setSnapshot(next)
      if (request.action === 'verify') {
        const ok = next.bindings.some(b => b.id === request.id && b.verified)
        setNotice(ok ? t('目标已验证，任务仍需单独授权。') : t('未通过验证，请核对连接和权限。'))
      } else if (request.action === 'bind') setNotice(t('已保存绑定，请验证目标。'))
      else if (request.action === 'revoke') setNotice(t('已撤销本次授权。'))
      else if (request.action !== 'list') setNotice(t('目标已更新。'))
    } catch (err) {
      // The driver may include a connection string or system error. Surface only known guidance.
      if (request.action === 'list') {
        setSnapshot(undefined)
        throw Error(t('无法读取本机能力，请确认当前空间和桌面版本后重新检测。'))
      }
      const stale = err instanceof Error && /\b(STALE_REF|NOT_BOUND)\b/.test(err.message)
      if (request.action === 'verify' || stale) {
        // Failed verification may have incremented the revision and revoked an old grant.
        setSnapshot(await capabilityCenter().catch(() => undefined))
        setError(stale ? t('目标已变化，请重新检测。') : t('未通过验证，请核对连接和权限。'))
        return
      }
      if (request.action === 'bind') throw Error(t('无法绑定，请核对标识、地址与配置。已解除的标识不能重新使用。'))
      throw Error(t('操作未完成，请重新检测后再试。'))
    } finally {
      lock.current = false
      setPending(false)
    }
  }, [])

  const refresh = useCallback(() => {
    if (desktop && team && !lock.current) void submit({ action: 'list' }).catch(e => setError(e.message))
  }, [desktop, team, submit])
  useEffect(refresh, [refresh])

  const ready = snapshot && bindingOptions(snapshot.providers).length > 0
  return <div className="space-y-4">
    <div className={row}>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="font-semibold">{t('能力中心')}</h2>
        <p className={small}>{!desktop ? t('请在桌面端检测和管理本机工具。')
          : team ? t('当前空间「{0}」 · 本机配置，不同步连接。', team.name) : t('请先选择工作区。')}</p>
      </div>
      {desktop && team && <Button type="button" size="sm" variant="outline" onClick={refresh} disabled={pending}
        isPending={pending && !editor}><RefreshCw aria-hidden="true" />{t('重新检测')}</Button>}
    </div>
    {error && <ErrorLine message={error} />}
    {notice && <p className="text-sm" role="status">{notice}</p>}
    <AvailableTools snapshot={snapshot} desktop={desktop} onBrowser={onBrowser} />
    {!desktop && <section className={panel}>
      <h3 className="text-sm font-semibold">{t('目标与授权')}</h3>
      <p className={small}>{t('网页端可以查看设置说明。连接验证、窗口选择、执行授权和本机活动仅在桌面端提供。')}</p>
    </section>}
    {desktop && snapshot && <>
      <section className={panel} aria-label={t('本机目标')}>
        <div className={row}>
          <h3 className="text-sm font-semibold">{t('本机目标')}</h3>
          <Button type="button" size="xs" disabled={pending || !ready} onClick={() => edit({ action: 'add' })}>
            <Plus aria-hidden="true" />{t('添加目标')}
          </Button>
        </div>
        <p className={small}>{t('检测到工具后可绑定目标。Bot 可申请的范围在 Bot 编辑器中设置，任务执行前仍需授权。')}</p>
        {!ready && <p className={small}>{t('暂无可绑定的工具。')}</p>}
        {!snapshot.bindings.length && <p className={small}>{t('当前空间尚未绑定目标。')}</p>}
        <ul className="divide-y divide-separator">
          {snapshot.bindings.map(target => <li className={row} key={target.id}>
            <div className="min-w-0 space-y-1">
              <h4 className="text-sm font-medium wrap-anywhere">{target.label} · {target.verified ? t('已验证') : t('待验证')}</h4>
              <p className={small}>{target.id} · {providerName(target.provider)} · {capabilityName(target.capability)} · {t(environments[target.environment])}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="outline" size="xs" disabled={pending} onClick={() => edit({ target, action: 'verify' })}>{t('验证目标')}</Button>
              <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={() => edit({ target, action: 'rename' })}>{t('重命名')}</Button>
              <Button type="button" variant="ghost" size="xs" disabled={pending || !ready} onClick={() => edit({ target, action: 'rebind' })}>{t('重新绑定')}</Button>
              <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={() => edit({ target, action: 'unbind' })}>{t('解除绑定')}</Button>
            </div>
          </li>)}
        </ul>
      </section>
      <CapabilityCompare bindings={snapshot.bindings} onRefresh={refresh} />
      <section className={panel} aria-label={t('当前授权')}>
        <h3 className="text-sm font-semibold">{t('当前授权')}</h3>
        {!snapshot.grants.length && <p className={small}>{t('当前空间没有运行中的本机授权。')}</p>}
        {snapshot.grants.map(grant => <div key={grant.id} className={row}>
          <div className="min-w-0 space-y-1">
            <p className="text-sm wrap-anywhere">Bot {grant.actorId} · {grant.targets.join(' / ')} · {grant.paused ? t('已暂停') : t('已授权')}</p>
            <p className={small}>{t('有效至 {0}', new Date(grant.expiresAt).toLocaleString())}</p>
          </div>
          <Button type="button" size="xs" variant="outline" disabled={pending}
            onClick={() => void submit({ action: 'revoke', id: grant.id }).catch(e => setError(e.message))}>
            {t('撤销授权')}
          </Button>
        </div>)}
      </section>
      <section className={panel} aria-label={t('本机活动')}>
        <h3 className="text-sm font-semibold">{t('本机活动')}</h3>
        {!snapshot.activity.length && <p className={small}>{t('暂无本机工具调用记录。')}</p>}
        <ol className="divide-y divide-separator">
          {snapshot.activity.map((entry, index) => <li className={row} key={index}>
            <span className="text-sm wrap-anywhere">{capabilityName(entry.capability)} · {entry.target}</span>
            <span className={small}>{statusName(entry.status)} · {new Date(entry.at).toLocaleString()}</span>
          </li>)}
        </ol>
      </section>
      {editor && <BindingEditor {...editor} snapshot={snapshot} submit={submit} close={() => edit(undefined)} />}
    </>}
  </div>
}

export function CapabilityCenter({ onBrowser }: { onBrowser: () => void }) {
  const desktop = useIsDesktopRuntime()
  const epoch = useSyncExternalStore(subscribeScope, generation, generation)
  return <ScopePanel key={epoch} desktop={desktop} onBrowser={onBrowser} />
}
