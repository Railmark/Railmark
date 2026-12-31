'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { generation } from '@/lib/cloud/scope'
import { t } from '@/lib/i18n'
import {
  type DesktopSettings, type DesktopStatus, notificationScope, reportStatus, saveDesktopSettings,
  useDesktopSettings, useDesktopStatus,
} from '@/lib/inbox/desktop-settings'
import { Tracker } from '@/lib/mygo-tracker'
import { Toggle } from './collab-settings'

function problem(status?: DesktopStatus) {
  if (status === 'unsupported') return t('当前桌面环境不支持系统通知，仍可在收件箱查看消息。')
  if (status === 'denied') return t('系统已拒绝通知。请在系统通知设置中允许 Railmark 发送通知，再重新开启。')
  if (status === 'timeout') return t('等待系统响应超时。请检查通知权限后重试。')
  if (status === 'failed') return t('无法提交通知。请检查系统通知设置后重试。')
}

export function DesktopNotificationSettings({ className }: { className?: string }) {
  const { scope, prefs } = useDesktopSettings()
  if (!scope) return null
  return <section className={className}>
    <h2 className="text-sm font-semibold">{t('桌面通知')}</h2>
    <Settings key={scope} scope={scope} prefs={prefs} />
  </section>
}

function Settings({ scope, prefs }: { scope: string, prefs: DesktopSettings }) {
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const status = useDesktopStatus(scope)
  const error = problem(status)

  useEffect(() => {
    let active = true
    void Tracker.notificationStatus().then(result => {
      if (active && result !== 'supported') reportStatus(scope, result)
    }).catch(() => { if (active) reportStatus(scope, 'failed') })
    return () => { active = false }
  }, [scope])

  function update(patch: Partial<DesktopSettings>) {
    setFailed(!saveDesktopSettings(scope, patch))
  }

  async function test(enable: boolean) {
    const token = generation()
    setSending(true)
    const result = await Tracker.notificationTest().catch(() => 'failed')
    setSending(false)
    if (token !== generation() || scope !== notificationScope()) return
    reportStatus(scope, result)
    if (result === 'submitted' && enable) update({ enabled: true })
  }

  return <>
    <Toggle label={t('允许系统通知')} value={prefs.enabled}
      desc={t('开启时会发送一条测试通知。Railmark 在后台运行时，只显示类别和数量。')}
      disabled={sending || (!prefs.enabled && status === 'unsupported')}
      change={enabled => enabled ? void test(true) : update({ enabled: false })} />
    {prefs.enabled && <>
      <Toggle label={t('提及与回复')} value={prefs.mentions}
        desc={t('有人在需求评论或群聊中提及或回复你时提醒。群聊沿用群免打扰和提醒范围。')}
        change={mentions => update({ mentions })} />
      <Toggle label={t('待我处理')} value={prefs.tasks}
        desc={t('提醒你处理审批、确认和交接。群免打扰不影响这些待办。')}
        change={tasks => update({ tasks })} />
      <Toggle label={t('审核结果')} value={prefs.results}
        desc={t('你提交的内容通过或退回时提醒。需你接手的结果只按「待我处理」提醒。')}
        change={results => update({ results })} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{t('仅对本机当前账号和工作区生效。关闭后仍可查看收件箱。')}</p>
        <Button type="button" size="xs" variant="secondary" isPending={sending} disabled={sending} onClick={() => void test(false)}>
          {t('发送测试通知')}
        </Button>
      </div>
    </>}
    {sending ? <p role="status" className="text-xs text-muted">{t('正在提交测试通知，请按系统提示操作。')}</p>
      : error ? <ErrorLine message={error} />
      : prefs.enabled && status === 'submitted' && <p role="status" className="text-xs text-muted">
        {t('已提交给系统。若未看到通知，请检查系统通知设置和专注模式。')}
      </p>}
    {failed && <ErrorLine message={t('保存失败，请检查本机存储权限。')} />}
  </>
}
