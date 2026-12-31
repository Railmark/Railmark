'use client'

import { useState } from 'react'
import { t } from '@/lib/i18n'
import type { CapabilityBinding, CenterRequest, CenterSnapshot } from '@/lib/capabilities/client'
import { Button } from '../ui/button'
import { ErrorLine, Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { OptionSelect } from '../ui/option-select'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { bindingOptions, capabilityName, environments, providerName } from './capability-options'
import { BindingFields, bindingData, TextField } from './capability-fields'

export type TargetAction = 'add' | 'rename' | 'rebind' | 'verify' | 'unbind'

type EditorProps = {
  snapshot: CenterSnapshot
  action: TargetAction
  target?: CapabilityBinding
  submit: (request: CenterRequest) => Promise<void>
  close: () => void
}

export function BindingEditor({ snapshot, action, target, submit, close }: EditorProps) {
  const choices = bindingOptions(snapshot.providers)
  const [choice, setChoice] = useState(() => target ? target.provider + '/' + target.capability : choices[0]?.value)
  const selected = choices.find(item => item.value === choice)
  const [environment, setEnvironment] = useState(target?.environment ?? 'test')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const editing = action === 'add' || action === 'rebind'
  const testOnly = selected?.provider === 'playwright' || selected?.capability.endsWith('.interact')
  const titles = {
    add: t('添加目标'), rebind: t('重新绑定'), rename: t('重命名目标'),
    unbind: t('解除绑定'), verify: t('验证目标'),
  }

  function request(form: FormData): CenterRequest {
    const label = String(form.get('label') ?? '').trim()
    if (target) {
      const { id, revision } = target
      if (action === 'rename') return { action, id, revision, label }
      if (action === 'verify') return { action, id, revision, secret: String(form.get('secret') ?? '') || undefined }
      if (action === 'unbind') return { action, id, revision }
    }
    const id = target?.id ?? String(form.get('id') ?? '').trim()
    if (!selected || !/^[a-z][a-z0-9-]{0,63}$/.test(id) || !label) throw Error(t('请检查目标标识和显示名称。'))
    if (!target && snapshot.bindings.some(item => item.id === id)) throw Error(t('该标识已使用，请更换标识。'))
    return { action: 'bind', revision: target?.revision, binding: {
      id, label, environment: testOnly ? 'test' : environment,
      provider: selected.provider, capability: selected.capability, ...bindingData(form, selected.provider),
    } }
  }

  return <Dialog open onOpenChange={open => { if (!open && !pending) close() }}>
    <DialogContent size="lg" scroll="inside" showCloseButton={!pending}>
      <DialogHeader>
        <DialogTitle>{titles[action]}{target && ' · ' + target.label}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {target && <span className="block">{providerName(target.provider)} · {capabilityName(target.capability)} · {target.id}</span>}
          {action === 'unbind' ? t('解除后会撤销关联授权。此目标标识不能再次使用，使用该目标的任务将需要重新配置。')
            : action === 'rebind' ? t('请重新输入连接信息。保存后撤销旧授权，新绑定需要重新验证。')
              : action === 'verify' ? t('验证工具与连接配置，不查询业务记录。重新验证将撤销旧授权。')
                : action === 'rename' ? t('只修改本机显示名称，目标标识保持不变。')
                  : t('连接只保存在本机当前空间。保存后还需验证，运行时单独授权。')}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        <form id="capability-binding" autoComplete="off" className="space-y-3" onSubmit={async event => {
          event.preventDefault()
          if (pending) return
          setError('')
          setPending(true)
          try {
            const payload = request(new FormData(event.currentTarget))
            await submit(payload)
            close()
          } catch (err) {
            setPending(false)
            setError(err instanceof Error ? err.message : t('操作未完成，请重新检测后再试。'))
          }
        }}>
          {action === 'add' && <TextField label={t('目标标识')} name="id" placeholder="orders-test"
            maxLength={64} description={t('以小写字母开头，仅含小写字母、数字和短横线。可在团队配置中引用，请勿填写敏感信息。')} />}
          {(editing || action === 'rename') && <TextField label={t('显示名称')} name="label" defaultValue={target?.label} maxLength={64} />}
          {editing && <>
            <Field id="binding-provider" label={t('本机工具与能力')}>
              <OptionSelect id="binding-provider" options={choices} value={selected?.value ?? ''} onChange={setChoice} />
            </Field>
          </>}
          {editing && selected && <>
            <Field id="binding-environment" label={t('目标环境')} description={testOnly ? t('交互操作仅用于测试环境。') : undefined}>
              <OptionSelect id="binding-environment" disabled={testOnly} value={testOnly ? 'test' : environment}
                onChange={setEnvironment} options={Object.entries(environments).map(([value, label]) => ({ value, label: t(label) }))} />
            </Field>
            <BindingFields key={selected.value} provider={selected.provider} capability={selected.capability} />
          </>}
          {action === 'verify' && target?.provider === 'cua-driver' &&
            <p className="text-xs text-muted">{t('将启动独立的受限 Cua Driver，核对应用、工具版本和权限。不会截屏或输入。')}</p>}
          {action === 'verify' && target && ['mysql', 'postgres'].includes(target.provider) &&
            <Field id="verify-secret" required label={t('连接密码')} description={t('密码仅用于当前桌面会话，重启后请重新提供。')}>
              <Input id="verify-secret" name="secret" required maxLength={1024} type="password" autoComplete="new-password" />
            </Field>}
        </form>
        <ErrorLine message={error} />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={close} disabled={pending}>{t('取消')}</Button>
        <Button type="submit" form="capability-binding" variant={action === 'unbind' ? 'destructive' : 'default'}
          isPending={pending} disabled={pending || (editing && !selected)}>
          {action === 'unbind' ? t('确认解除') : action === 'verify' ? t('开始验证') : t('保存')}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
