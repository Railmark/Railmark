import { useId, useState } from 'react'
import { Switch } from '@heroui/react/switch'
import { Field, ErrorLine } from '@/components/ui/form-parts'
import { OptionSelect } from '@/components/ui/option-select'
import { useTeamStore } from '@/lib/cloud/team-store'
import { currentMember } from '@/lib/collab/plan'
import { useCollabList } from '@/lib/collab/store'
import { allowsInvites, saveInvites, allowsGuestBots, saveGuestBots, allowsSuggestions, saveSuggestions, type NoticeMode } from '@/lib/collab/settings'
import { t } from '@/lib/i18n'
import { BatchLimitField } from '../team/workflow-overview-body'
import { ExecutionSettings } from './collab-execution-settings'
import { DesktopNotificationSettings } from './desktop-notification-settings'
import { NodeSettings } from './collab-node-settings'
import { useNoticeSettings, useRoomData } from '../collab/rooms'

const panel = 'space-y-4 rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] p-4'

export function Toggle({ label, desc, value, change, disabled }: {
  label: string, desc: string, value: boolean, change: (next: boolean) => void, disabled?: boolean
}) {
  const id = useId()
  return <div className="flex items-center justify-between gap-4">
    <div className="min-w-0 space-y-1">
      <h3 className="text-sm font-medium wrap-anywhere">{label}</h3>
      <p id={id} className="text-xs leading-relaxed text-muted">{desc}</p>
    </div>
    <Switch size="sm" className="shrink-0" aria-label={label} aria-describedby={id}
      isSelected={value} onChange={change} isDisabled={disabled}>
      <Switch.Content><Switch.Control><Switch.Thumb /></Switch.Control></Switch.Content>
    </Switch>
  </div>
}

export function CollabSettingsPanel() {
  const actorId = useTeamStore(state => currentMember(state).member?.id)
  const cloud = useTeamStore(state => currentMember(state).cloud)
  const teamId = useTeamStore(state => state.activeTeamId)
  const flows = useTeamStore(state => state.workflows).filter(flow => flow.id > 0 && flow.teamId === teamId)
  const [selected, select] = useState<number>()
  const flow = flows.find(item => item.id === selected) ?? flows[0]
  return <div className="space-y-4">
    <DesktopNotificationSettings className={panel} />
    {actorId && <NoticePanel key={actorId} actorId={actorId} />}
    <section className={panel}>
      <h2 className="text-sm font-semibold">{t('编排流设置')}</h2>
      {flow ? <>
        <Field id="collab-settings-flow" label={t('编排流')}>
          <OptionSelect id="collab-settings-flow" value={String(flow.id)} onChange={id => select(Number(id))}
            options={flows.map(item => ({ value: String(item.id), label: item.name }))} />
        </Field>
        <FlowSettings key={flow.id} workflowId={flow.id} cloud={!!cloud} />
        {actorId && <SuggestionSetting key={flow.id + ':' + actorId} actorId={actorId} workflowId={flow.id} />}
      </> : <p className="text-xs text-muted">{t('保存编排流后可设置分批执行。')}</p>}
    </section>
  </div>
}

function SuggestionSetting({ workflowId, actorId }: { workflowId: number, actorId: number }) {
  const [enabled, setEnabled] = useState(() => allowsSuggestions(workflowId, actorId))
  const [failed, setFailed] = useState(false)
  return <>
    <Toggle label={t('允许 Bot 建议咨询')} value={enabled}
      desc={t('默认关闭。开启后，仅你在本机查看此编排流的群时，正式节点产物中的「@节点 Bot 问题？」会显示咨询建议。你可审阅并手动发送或排队。关闭后隐藏建议，已排队的咨询仍可撤销。')}
      change={value => {
        const saved = saveSuggestions(workflowId, actorId, value)
        setFailed(!saved)
        if (saved) setEnabled(value)
      }} />
    {failed && <ErrorLine message={t('保存失败，请检查本机存储权限。')} />}
  </>
}

function FlowSettings({ workflowId, cloud }: { workflowId: number, cloud: boolean }) {
  const [enabled, setEnabled] = useState(() => allowsInvites(workflowId))
  const [guests, setGuests] = useState(() => allowsGuestBots(workflowId))
  const [failed, setFailed] = useState(false)
  return <>
    <BatchLimitField workflowId={workflowId} />
    <ExecutionSettings workflowId={workflowId} />
    <Toggle label={t('允许临时 Bot 咨询')} value={guests}
      desc={t('默认开启，仅对你在本机用此编排流新建的群生效。群成员可在桌面端咨询团队内已启用且配置了兼容 OpenAI 接口的直连 Bot。临时 Bot 只读分析所选内容，不改承接关系，无写入、审批或实测权限。关闭后新群仅可咨询原编排流中的 Bot。')}
      change={value => {
        const saved = saveGuestBots(workflowId, value)
        setFailed(!saved)
        if (saved) setGuests(value)
      }} />
    {cloud && <Toggle label={t('允许临时邀请真人')} value={enabled}
      desc={t('默认开启，仅对你在本机用此编排流新建的群生效。开启后群成员可邀请团队真人参与讨论，关闭后仅流程成员参与。已有群沿用创建时的设置。')}
      change={value => {
        const saved = saveInvites(workflowId, value)
        setFailed(!saved)
        if (saved) setEnabled(value)
      }} />}
    {failed && <ErrorLine message={t('保存失败，请检查本机存储权限。')} />}
    <NodeSettings workflowId={workflowId} />
  </>
}

function NoticePanel({ actorId }: { actorId: number }) {
  const data = useRoomData()
  const sessions = useCollabList().filter(item => data?.rooms[item.id]?.isMember)
  const { settings, save } = useNoticeSettings(actorId)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<string>()
  const [selected, select] = useState<string>()
  const session = sessions.find(item => item.id === selected) ?? sessions[0]
  const room = session && data?.rooms[session.id]
  return <section className={panel}>
    <h2 className="text-sm font-semibold">{t('群消息通知')}</h2>
    <Field id="collab-notices" label={t('收件箱提醒范围')}
      description={t('仅对本机当前账号的协作群生效。默认提醒提及、引用回复和邀请。选择全部可收到所有群讨论提醒，选择仅待办会关闭群消息和执行结果提醒。正式待办始终保留。')}>
      <OptionSelect id="collab-notices" value={settings.mode}
        onChange={value => setFailed(!save({ mode: value as NoticeMode }))}
        options={[
          { value: 'all', label: t('全部群消息') },
          { value: 'mentions', label: t('仅提及、回复和邀请') },
          { value: 'tasks', label: t('仅待办') },
        ]} />
    </Field>
    <Toggle label={t('执行失败提醒')} value={settings.failed} disabled={settings.mode === 'tasks'}
      desc={t('默认开启，当前账号参与的群执行失败时在收件箱提醒。关闭后仍可在会话列表查看失败状态。')}
      change={failed => setFailed(!save({ failed }))} />
    <Toggle label={t('执行完成提醒')} value={settings.completed} disabled={settings.mode === 'tasks'}
      desc={t('默认开启，当前账号参与的群执行完成时在收件箱提醒。关闭后仍可在已归档会话中查看结果。')}
      change={completed => setFailed(!save({ completed }))} />
    <Toggle label={t('等待人工介入')} value={settings.intervention !== false} disabled={settings.mode === 'tasks'}
      desc={t('默认开启，群内其他成员等待确认时提醒。')}
      change={intervention => setFailed(!save({ intervention }))} />
    <Toggle label={t('Bot 每步执行通知')} value={!!settings.steps} disabled={settings.mode === 'tasks'}
      desc={t('默认关闭，开启后每个 Bot 节点提交结果时提醒。')}
      change={steps => setFailed(!save({ steps }))} />
    {session && room && data && <>
      <Field id="collab-settings-room" label={t('协作群')}>
        <OptionSelect id="collab-settings-room" value={session.id} onChange={select}
          options={sessions.map(item => ({ value: item.id, label: item.requirementKey + ' · ' + item.name }))} />
      </Field>
      <Toggle label={t('群免打扰')} value={!!room.preference.muted} disabled={!!pending}
        desc={t('默认关闭。开启后仅对你隐藏此群的消息和执行结果提醒，未读消息与待办仍保留。关闭后按个人通知偏好恢复提醒。')}
        change={async muted => {
          setPending(session.id)
          try { await data.prefer(session.id, { muted }) }
          catch { setFailed(true) }
          finally { setPending(undefined) }
        }} />
    </>}
    {failed && <ErrorLine message={t('保存失败，请检查本机存储权限。')} />}
    {data?.error && <ErrorLine message={data.error} />}
  </section>
}
