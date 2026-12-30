'use client'

import { useEffect, useState } from 'react'
import { capabilityCenter, type CapabilityBinding } from '@/lib/capabilities/client'
import { capabilityIds, capabilityKey, capabilityLabel, maxCapabilities, pairedRead, selectCapability,
  type BotCapability, type NodeCapability } from '@/lib/capabilities/policy'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'

function availableChoices(bindings: CapabilityBinding[]) {
  const choices = new Map<string, BotCapability>()
  for (const binding of bindings) {
    const capability = capabilityIds.find(id => binding.capability === id)
    if (!capability || !/^[a-z][a-z0-9-]{0,63}$/.test(binding.id)) continue
    const item = { capability, target: binding.id }
    const read = pairedRead(item)
    if (read) choices.set(capabilityKey(read), read)
    choices.set(capabilityKey(item), item)
  }
  return choices
}

export function BotCapabilities({ value = [], disabled = false, onChange }: {
  value?: BotCapability[], disabled?: boolean, onChange: (selection?: BotCapability[]) => void,
}) {
  const desktop = useIsDesktopRuntime()
  const scope = useTeamStore(scopeKey)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<{ scope: string, bindings?: CapabilityBinding[], error?: boolean }>()
  useEffect(() => {
    if (!open || !desktop) return
    let live = true
    setState(undefined)
    capabilityCenter().then(({ bindings }) => {
      if (live) setState({ scope, bindings })
    }).catch(() => { if (live) setState({ scope, error: true }) })
    return () => { live = false }
  }, [open, desktop, scope])

  const bindings = desktop && state?.scope === scope ? state.bindings : undefined
  const choices = availableChoices(bindings ?? [])
  for (const item of value) choices.set(capabilityKey(item), item)
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="min-w-0 text-xs">
    <summary className="cursor-pointer font-medium">{t('可申请的本机能力')} · {value.length}</summary>
    {open && <fieldset disabled={disabled} className="mt-2 grid gap-2">
      <p className="text-muted">{t('仅保存能力和目标标识。节点另选范围，执行时须经本机确认。')}</p>
      {!desktop ? <p>{t('请在桌面端绑定目标并配置能力。')}</p>
        : state?.scope === scope && state.error ? <p role="alert">{t('本机目标读取失败，请在能力中心重新检测。')}</p>
        : !bindings ? <p role="status">{t('正在加载…')}</p>
        : !bindings.length && <p>{t('请先在能力中心添加目标。')}</p>}
      {[...choices.entries()].map(([key, item]) => {
        const selected = value.some(row => capabilityKey(row) === key)
        const binding = bindings?.find(b => b.id === item.target)
        const next = selectCapability(value, item, !selected)
        return <label key={key} className="flex min-w-0 items-start gap-2">
          <input type="checkbox" checked={selected} disabled={!selected && (!binding || next.length > maxCapabilities)}
            onChange={() => onChange(next)} />
          <span className="min-w-0 wrap-anywhere">
            {capabilityLabel(item.capability)} · {item.target}
            {binding ? <small className="block text-muted">{binding.label} · {binding.environment}
              {!binding.verified && ' · ' + t('待验证')}</small>
              : bindings && <small className="block text-warning">{t('此设备未绑定')}</small>}
          </span>
        </label>
      })}
    </fieldset>}
  </details>
}

export function NodeCapabilities({ ceiling, value, onChange }: {
  ceiling: BotCapability[], value: NodeCapability[], onChange: (items: NodeCapability[]) => void,
}) {
  if (!ceiling.length && !value.length) return null
  const missing = value.some(n => !ceiling.some(row => capabilityKey(row) === capabilityKey(n)))
  return <fieldset className="grid gap-2 text-sm">
    <legend className="font-medium">{t('节点可申请的本机能力')}</legend>
    <p className="text-xs text-muted">{t('默认关闭。无法取得必需权限时停止该节点，可选项可跳过。')}</p>
    {missing && <button type="button" className="text-warning" onClick={() => onChange([])}>
      {t('原配置已失效，清空后重选')}
    </button>}
    {ceiling.map(item => {
      const key = capabilityKey(item)
      const selected = value.find(row => capabilityKey(row) === key)
      return <label key={key} className="flex min-w-0 items-center justify-between gap-2">
        <span className="wrap-anywhere">{capabilityLabel(item.capability)} · {item.target}</span>
        <select disabled={missing} className="bg-transparent" value={selected ? selected.required ? 'required' : 'optional' : 'off'}
          onChange={event => {
            const mode = event.target.value
            onChange(selectCapability(value, { ...item, required: mode === 'required' }, mode !== 'off'))
          }}>
          <option value="off">{t('关闭')}</option>
          <option value="optional">{t('可选')}</option>
          <option value="required">{t('必需')}</option>
        </select>
      </label>
    })}
  </fieldset>
}
