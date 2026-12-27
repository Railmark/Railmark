import { useState } from 'react'
import { Monitor } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BotEngine } from '@/lib/cloud/types'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { consultEngineLabel } from '@/lib/consult/labels'
import { nodeScope } from '@/lib/consult/device'
import { dispatch, type DispatchMode } from '@/lib/dispatch'
import { consultNode, type ConsultCredentials } from '@/lib/mygo-consult'
import { t } from '@/lib/i18n'
import type { Controls } from './panel'
import styles from './panel.module.scss'

const keys = { openai: 'OpenAI · Codex', anthropic: 'Anthropic · Claude', grok: 'xAI · Grok', gemini: 'Google · Pi', custom: 'OpenAI Compatible' }

export function Devices({ state, admin, busy, perform }: Controls) {
  const desktop = useIsDesktopRuntime()
  const [mode, choose] = useState<DispatchMode>('personal')
  const [revoke, confirm] = useState('')
  const [name, rename] = useState('')
  return <>
    <div>
      {state.nodes.map(node => <div key={node.id} className={styles.row}>
        <Monitor size={16} className={node.online ? 'text-success' : 'text-muted'} />
        <div>
          <strong>{node.name} · {node.online ? t('在线') : t('离线')}</strong>
          <small>{node.mode === 'team' ? t('团队额度') : t('个人额度')}
            {node.preferred && ' · ' + t('首选电脑')} · {node.engines.filter((e): e is BotEngine => !e.startsWith('pi:')).map(consultEngineLabel).join(' / ') || t('暂无可用引擎')}</small>
        </div>
        {node.mode === 'personal' && node.mine && !node.preferred &&
          <Button size="xs" variant="outline" disabled={busy} onClick={() =>
            void perform(() => dispatch.prefer(node.id), t('已更新首选电脑'))}>{t('设为首选')}</Button>}
        {(node.mode === 'personal' ? node.mine : admin) && (revoke !== node.id
          ? <Button variant="ghost" size="xs" disabled={busy} onClick={() => confirm(node.id)}>{t('撤销授权')}</Button>
          : <>
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => confirm('')}>{t('取消')}</Button>
            <Button size="xs" variant="destructive" disabled={busy} onClick={() => void perform(async () => {
              await dispatch.revoke(node.id)
              confirm('')
              if (desktop) {
                const scope = nodeScope(node.mode)
                const local = await consultNode(scope, 'status')
                if (local.nodeId === node.id) await consultNode(scope, 'forget')
              }
            }, t('已撤销设备授权'))}>{t('确认撤销')}</Button>
          </>)}
      </div>)}
      {!state.nodes.length && <strong>{t('尚未配对电脑')}</strong>}
    </div>
    <small>{t('个人额度优先使用当前桌面端，Web 使用首选电脑。离线后需手动重试。')}</small>
    {desktop ? <form onSubmit={e => {
      e.preventDefault()
      const form = e.currentTarget
      const data = new FormData(form)
      const credentials = Object.fromEntries(Object.entries(Object.fromEntries(data))
        .filter(([,v]) => String(v).trim()).map(([k,v]) => [k,String(v).trim()])) as ConsultCredentials
      void perform(async () => {
        if (mode === 'team' && !Object.keys(keys).some(k => credentials[k as keyof ConsultCredentials]))
          throw Error(t('请至少填写一项团队专用授权'))
        if (!!credentials.custom !== !!credentials.customBaseUrl) throw Error(t('请同时填写兼容服务地址与密钥'))
        await consultNode({ ...nodeScope(mode), credentials: mode === 'team' ? credentials : undefined }, 'pair', name.trim())
        rename('')
        form.reset()
      }, t('设备已配对'))
    }}>
      <div className={styles.fields}>
        <label>{t('电脑名称')}<input value={name} required maxLength={60} onChange={e => rename(e.target.value)} /></label>
        {admin && <label>{t('授权来源')}<select value={mode} onChange={e => choose(e.target.value as DispatchMode)}>
          <option value="personal">{t('个人额度')}</option><option value="team">{t('团队额度')}</option>
        </select></label>}
      </div>
      {mode === 'team' && admin && <>
        <small>{t('仅使用团队专用密钥，保存在这台电脑上。留空的引擎不会代用个人账号。')}</small>
        <div className={styles.fields}>
          {Object.entries(keys).map(([id,label]) => <label key={id}>{label}
            <input type="password" placeholder="API Key" name={id} autoComplete="new-password" /></label>)}
          <label>{t('兼容服务地址')}<input type="url" name="customBaseUrl" placeholder="https://…" /></label>
        </div>
      </>}
      <small>{mode === 'team' ? t('团队可用此授权进行只读咨询。协作中的代码修改需另行确认。')
        : t('本人可从 Web 发起只读咨询。此电脑上的协作执行使用个人额度，修改代码需另行确认。')}</small>
      <Button className="justify-self-end" disabled={busy || !name.trim() || (!admin && mode === 'team')} type="submit">{t('配对当前电脑')}</Button>
    </form> : <small>{t('请在需要授权的电脑上打开 Railmark 桌面端完成配对。')}</small>}
  </>
}
