import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTeamStore } from '@/lib/cloud/team-store'
import { appLocale, t } from '@/lib/i18n'
import { dispatch, dispatchMessage, type DispatchJob } from '@/lib/dispatch'
import { statusText } from '@/lib/consult/labels'
import type { Controls } from './panel'
import styles from './panel.module.scss'

function Meter({ label, limit, used, held, warn }: { label: string, limit?: number, used: number, held: number, warn: boolean }) {
  const left = limit == null ? null : Math.max(0, limit - used - held)
  return <div className="grid gap-1.5 tabular-nums">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <strong>{label}</strong>
      <span className={warn || left === 0 ? 'text-warning' : ''}>
        {left == null ? t('待配置') : left === 0 ? t('已达上限') : t('剩余 {0}', +left.toFixed(5))}
      </span>
    </div>
    <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary">
      <div className={warn ? 'h-full bg-warning' : 'h-full bg-accent'}
        style={{ width: (limit ? Math.min(100, (used + held) * 100 / limit) : 0) + '%' }} />
    </div>
    <small>{t('已用 {0} · 预留 {1} · 上限 {2}', used, held, limit ?? '—')}{warn && !!left && ' · ' + t('已达 80%')}</small>
  </div>
}

export function Budget({ state: { budget, usage }, admin, busy, perform }: Controls) {
  return <>
    <strong>{usage.month} · {t('团队额度')}</strong>
    <Meter label={t('金额') + ' · ' + (budget?.currency ?? '—')} limit={budget?.amount}
      used={usage.amount} held={usage.reservedAmount} warn={usage.warnAmount} />
    <Meter label={t('调用次数')} limit={budget?.calls} used={usage.calls} held={usage.reservedCalls} warn={usage.warnCalls} />
    <small>Tokens · {usage.tokens ?? '—'}　{t('用量未知 {0} 笔', usage.unknownTokens)}</small>
    {admin && <form key={JSON.stringify(budget)} onSubmit={e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      void perform(() => dispatch.budget({ amount: Number(data.get('amount')), calls: Number(data.get('calls')),
        currency: data.get('currency') === 'USD' ? 'USD' : 'CNY', timezone: String(data.get('timezone')).trim() }), t('月度预算已保存'))
    }}>
      <div className={styles.fields}>
        <label>{t('月度金额')}<input name="amount" type="number" required min="0" step="0.01" defaultValue={budget?.amount} /></label>
        <label>{t('月度次数')}<input name="calls" type="number" required min="0" step="1" defaultValue={budget?.calls} /></label>
      </div>
      <div className={styles.fields}>
        <label>{t('币种')}<select name="currency" defaultValue={budget?.currency || 'CNY'}><option>CNY</option><option>USD</option></select></label>
        <label>{t('重置时区')}<input name="timezone" required defaultValue={budget?.timezone || 'Asia/Shanghai'} /></label>
      </div>
      <small>{t('两项额度独立控制。达到上限后暂停对应调用，不会改用个人额度。')}</small>
      <Button className="justify-self-end" type="submit" disabled={busy}>{t('保存预算')}</Button>
    </form>}
  </>
}

export function Ledger(props: Controls) {
  const [unsettled, filter] = useState(false)
  const jobs = props.state.jobs.filter(j => !unsettled || j.unsettled)
  return <div>
    <div className="flex items-center justify-between gap-2">
      <strong>{t('最近的调用')} · {jobs.length}</strong>
      <Button size="xs" variant={unsettled ? 'secondary' : 'ghost'} aria-pressed={unsettled}
        onClick={() => filter(!unsettled)}>{t('仅待核账')}</Button>
    </div>
    {jobs.map(j => <Entry key={j.id + j.status + j.started} {...props} job={j} />)}
    {!jobs.length && <p className="py-8 text-center text-muted">{t('暂无调用记录')}</p>}
  </div>
}

function Entry({ job, state, busy, admin, perform }: Controls & { job: DispatchJob }) {
  const [checking, check] = useState(false)
  const [started, setStarted] = useState(job.status === 'unknown' ? job.started : true)
  const actors = useTeamStore(s => s.actors)
  const canReconcile = job.unsettled && (job.mode === 'team' ? admin : job.mine)
  const node = state.nodes.find(n => n.id === job.nodeId)
  const bot = actors.find(a => a.id === job.botId)
  return <div className={styles.row}>
    <div>
      <strong>{bot?.displayName || '#' + job.botId} · {job.status === 'unknown' && canReconcile ? t('结果待核对') : statusText(job.status)}</strong>
      <small>{job.requester} · {new Date(job.createdAt).toLocaleString(appLocale)}</small>
      <small>{node?.name || job.nodeId || '—'} · {job.engine} · {job.model}</small>
      <small>{job.mode === 'team' ? t('团队额度') : t('个人额度')} · {job.meter === 'amount'
        ? (job.cost ?? '—') + ' ' + job.currency : t('调用次数') + ' ' + Number(job.started)} · Tokens {job.tokens ?? '—'}</small>
      {job.reason && <small>{dispatchMessage(job.reason)}</small>}
    </div>
    {canReconcile &&
      <Button size="xs" variant="outline" onClick={() => check(!checking)}>{checking ? t('取消') : t('核账')}</Button>}
    {checking && canReconcile && <form className="basis-full" onSubmit={e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      void perform(() => dispatch.reconcile({ jobId: job.id, started,
        cost: data.has('cost') ? Number(data.get('cost')) : undefined }), t('已核账'))
    }}>
      <label>{t('实际启动情况')}<select disabled={job.status !== 'unknown'} value={String(started)} onChange={e => setStarted(e.target.value === 'true')}>
        <option value="true">{t('已启动')}</option><option value="false">{t('未启动')}</option>
      </select></label>
      {started && job.meter === 'amount' && <label>{t('已核实金额')} · {job.currency}
        <input type="number" name="cost" min="0" step="any" required /></label>}
      <Button disabled={busy} type="submit" className="justify-self-end">{t('确认核账')}</Button>
    </form>}
  </div>
}
