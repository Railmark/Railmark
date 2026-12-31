'use client'

import { useEffect, useRef, useState } from 'react'
import { type CapabilityBinding, capabilityScope } from '@/lib/capabilities/client'
import { ensureCurrent, generation, subscribeScope } from '@/lib/cloud/scope'
import { t } from '@/lib/i18n'
import { Automation } from '@/lib/mygo-automation'
import { Button } from '@/components/ui/button'

const field = 'mt-1 block h-9 w-full rounded-md border border-separator bg-transparent px-2 text-sm'

export function CapabilityCompare({ bindings, onRefresh }: { bindings: CapabilityBinding[], onRefresh: () => void }) {
  const [webId, setWeb] = useState('')
  const [dbId, setDb] = useState('')
  const [orderId, setOrder] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const pending = useRef(false)
  const websites = bindings.filter(b => b.verified && ['ego', 'playwright'].includes(b.provider) &&
    ['web.read', 'web.interact'].includes(b.capability))
  const web = websites.find(b => b.id === webId)
  const databases = bindings.filter(b => b.verified && b.capability === 'db.read' && b.environment === web?.environment)
  const db = databases.find(b => b.id === dbId)
  const valid = web && db && /^[a-zA-Z0-9_-]{1,64}$/.test(orderId)
  const identity = JSON.stringify([web?.id, web?.revision, db?.id, db?.revision, orderId])
  useEffect(() => { setResult('') }, [identity])
  useEffect(() => subscribeScope(() => { setResult(''); setWeb(''); setDb(''); setOrder('') }), [])
  const compare = async () => {
    if (pending.current || !valid) return
    pending.current = true
    setBusy(true)
    setResult('')
    const epoch = generation()
    try {
      const scope = await capabilityScope()
      ensureCurrent(epoch)
      const verdict = await Automation.compareCapabilityStatus(scope, web.id, web.revision, db.id, db.revision, orderId)
      ensureCurrent(epoch)
      setResult(verdict === 'match' ? t('支付状态一致') : verdict === 'mismatch' ? t('支付状态不一致') :
        t('无法核对，请检查是否有唯一订单记录和可识别的支付状态。'))
    } catch {
      if (generation() === epoch) setResult(t('核对未完成，请检查目标、查询模板和本次授权。'))
    } finally {
      setBusy(false)
      pending.current = false
      if (generation() === epoch) onRefresh()
    }
  }
  const options = (items: CapabilityBinding[]) => items.map(b =>
    <option key={b.id} value={b.id}>{b.label} · {b.environment}</option>)
  return (
    <section className="space-y-3" aria-label={t('本机核对订单')}>
      <h3 className="text-sm font-semibold">{t('本机核对订单')}</h3>
      <p className="text-xs text-muted">{t('使用已验证的订单网页和同环境的只读库，各读取一次支付状态。仅显示本次核对结论，不计为正式验收。')}</p>
      <p className="text-xs text-muted">{t('网页地址需包含订单号占位符，视图和查询均使用 order-status，参数为 orderId。')}</p>
      <fieldset className="grid gap-3 text-xs sm:grid-cols-3" disabled={busy}>
        <label>{t('订单网页')}
          <select className={field} value={web?.id ?? ''} onChange={e => { setWeb(e.target.value); setDb('') }}>
            <option value="">{t('选择网页目标')}</option>{options(websites)}
          </select>
        </label>
        <label>{t('只读订单库')}
          <select disabled={!web} className={field} value={db?.id ?? ''} onChange={e => setDb(e.target.value)}>
            <option value="">{t('选择同环境数据源')}</option>{options(databases)}
          </select>
        </label>
        <label>{t('订单号')}
          <input className={field} value={orderId} autoComplete="off" placeholder="O-42" maxLength={64}
            onChange={e => setOrder(e.target.value)} />
        </label>
      </fieldset>
      <Button type="button" size="sm" variant="outline" disabled={busy || !valid} onClick={() => void compare()}>
        {busy ? t('正在核对…') : t('允许本次只读核对')}
      </Button>
      <p aria-live="polite" className="text-sm">{result}</p>
    </section>
  )
}
