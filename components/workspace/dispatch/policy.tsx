import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { TeamActor } from '@/lib/cloud/types'
import { consultEngineLabel, isolatedEngine, supportsTeamPi } from '@/lib/consult/labels'
import { useTeamStore } from '@/lib/cloud/team-store'
import { dispatch, type DispatchMode, type DispatchMeter } from '@/lib/dispatch'
import { t } from '@/lib/i18n'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import type { Controls } from './panel'
import styles from './panel.module.scss'

export function BotPolicy({ bot, ...props }: Controls & { bot?: TeamActor }) {
  const { actors, activeTeamId } = useTeamStore()
  const bots = actors.filter(a => a.teamId === activeTeamId && a.kind === 'bot')
  const [id, choose] = useState(bot?.id)
  const current = bots.find(a => a.id === id) || bots[0]
  if (!current) return <small>{t('请先新建 Bot')}</small>
  return <>
    <div className="flex items-center gap-2">
      <BotCharacterAvatar avatar={current.botConfig?.avatar} seed={{id:current.id,role:current.botRole}} size={32} />
      <select aria-label={t('选择 Bot')} value={current.id} disabled={props.busy} onChange={e => choose(Number(e.target.value))}>
        {bots.map(a => <option key={a.id} value={a.id}>{a.displayName} · {consultEngineLabel(a.botEngine || 'codex')}</option>)}
      </select>
    </div>
    <PolicyForm key={current.id + ':' + props.state.policies.find(p => p.botId === current.id)?.version} bot={current} {...props} />
  </>
}

function PolicyForm({ bot, state, admin, busy, perform }: Controls & { bot: TeamActor }) {
  const policy = state.policies.find(p => p.botId === bot.id)
  const [mode, setMode] = useState<DispatchMode>(policy?.mode || 'personal')
  const [choice, setMeter] = useState<DispatchMeter>(policy?.meter || 'calls')
  const [model, setModel] = useState(policy?.model || bot.botConfig?.modelOverride || '')
  const [nodeId, setNode] = useState(policy?.nodeId || '')
  const [cost, setCost] = useState(String(policy?.maxCost || ''))
  const nodes = state.nodes.filter(n => n.mode === 'team')
  const team = mode === 'team'
  const node = nodes.find(n => n.id === nodeId)
  const engine = bot.botEngine || 'codex'
  const metered = engine === 'grok' || engine === 'custom'
  const meter = metered ? choice : 'calls'
  const unavailable = team && !node?.engines.includes(engine)
  const badProvider = team && engine === 'pi' && !!node && !supportsTeamPi(model, node.engines)
  if (!isolatedEngine(engine)) return <small>{t('该引擎暂不支持隔离咨询')}</small>
  if (!admin && !policy) return <small>{t('请管理员先配置 Bot 的执行授权')}</small>
  return <form onSubmit={e => {
    e.preventDefault()
    if (badProvider || unavailable || !admin || busy || !model.trim()) return
    void perform(() => dispatch.policy({ botId: bot.id, mode, meter: team ? meter : 'calls',
      model: model.trim(), nodeId: team ? nodeId : undefined,
      maxCost: team && meter === 'amount' ? Number(cost) : undefined }), t('执行授权已保存'))
  }}>
    <div className={styles.fields}>
      <label>{t('授权来源')}<select value={mode} disabled={!admin || busy} onChange={e => setMode(e.target.value as DispatchMode)}>
        <option value="personal">{t('个人额度')}</option><option value="team">{t('团队额度')}</option>
      </select></label>
      <label>{t('指定模型')}<input required maxLength={128} readOnly={!admin || busy}
        value={model} onChange={e => setModel(e.target.value)} /></label>
    </div>
    {team && <>
      <label>{t('团队电脑')}<select required value={nodeId} disabled={!admin || busy} onChange={e => setNode(e.target.value)}>
        <option value="">{t('请选择已授权的电脑')}</option>
        {nodes.map(n => <option key={n.id} value={n.id}>{n.name} · {n.online ? t('在线') : t('离线')}</option>)}
      </select></label>
      {engine === 'pi' && node && <small>{t('已授权的 Pi 提供商')} · {node.engines.filter(e => e.startsWith('pi:')).map(e => e.slice(3)).join(' / ') || '—'}</small>}
      {badProvider && <small role="status">{t('请为 Pi 选择团队电脑已授权的模型提供商')}</small>}
      {unavailable && <small>{node ? t('电脑缺少指定引擎') : nodes.length ? t('请选择已授权的电脑') : t('请先在执行设备中配对团队电脑')}</small>}
      <div className={styles.fields}>
        <label>{t('计量方式')}<select disabled={!admin || busy} value={meter} onChange={e => setMeter(e.target.value as DispatchMeter)}>
          <option value="calls">{t('调用次数')}</option>{metered && <option value="amount">{t('金额')}</option>}</select></label>
        {meter === 'amount' && <label>{t('单次预留上限')} · {state.budget?.currency}
          <input type="number" required min="0.0001" step="0.0001" value={cost} readOnly={!admin || busy} onChange={e => setCost(e.target.value)} /></label>}
      </div>
      <small>{meter === 'amount' ? t('费用未知时保留预留额度，管理员须在调用记录中核账。')
        : t('每次实际启动计一次。次数限制无法封顶供应商费用。')}</small>
      {!state.budget && <small>{t('请设置月度预算后再发起调用')}</small>}
    </>}
    <small>{t('评论咨询与经确认的协作执行共用此授权，不会自动切换电脑或额度。')}</small>
    {admin && <Button className="justify-self-end" type="submit" disabled={busy || unavailable || badProvider || !model.trim()}>{t('保存授权')}</Button>}
  </form>
}
