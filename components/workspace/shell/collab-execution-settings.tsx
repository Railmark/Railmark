import { useState } from 'react'
import { Field, ErrorLine } from '@/components/ui/form-parts'
import { OptionSelect } from '@/components/ui/option-select'
import { codeModeEnabled, executionLimits, executionSettings, retrySettings, saveCodeMode, saveExecutionSettings } from '@/lib/collab/execution-settings'
import { t } from '@/lib/i18n'
import { Toggle } from './collab-settings'
import { flowControls, saveFlowControls } from '@/lib/collab/flow-controls'

export function ExecutionSettings({ workflowId }: { workflowId: number }) {
  const [settings, set] = useState(() => executionSettings(workflowId))
  const limits = executionLimits(workflowId)
  const retries = retrySettings(workflowId)
  const [codeMode, setCodeMode] = useState(() => codeModeEnabled(workflowId))
  const [failed, setFailed] = useState(false)
  const [controls, setControls] = useState(() => flowControls(workflowId))
  function changeControl(key: keyof typeof controls, enabled: boolean) {
    const saved = saveFlowControls(workflowId, { [key]: enabled })
    setFailed(!saved)
    if (saved) setControls(flowControls(workflowId))
  }
  function save(change: Partial<typeof settings>) {
    const saved = saveExecutionSettings(workflowId, change)
    setFailed(!saved)
    if (saved) set(executionSettings(workflowId))
  }
  return <>
    <Toggle label={t('需求状态联动')} value={controls.state} change={value => changeControl('state', value)}
      desc={t('默认关闭。对新群生效。节点通过后显示待应用状态，需由负责人确认更新。签署或交付中的需求须等协作完成。')} />
    <Toggle label={t('补充需求确认')} value={controls.confirm} change={value => changeControl('confirm', value)}
      desc={t('默认开启。只影响新群中无关联仓库的只读顾问流程。澄清、签署和交付流程保留确认节点。')} />
    <Toggle label={t('补充人工验收')} value={controls.review} change={value => changeControl('review', value)}
      desc={t('默认开启。只影响新群中无关联仓库的只读顾问流程。显式验收节点和交付门禁始终保留。')} />
    <Toggle label={t('Code Mode')} value={codeMode}
      desc={t('默认开启，适用于本机当前账号和团队下此编排流的后续 Bot 调用，包括已有群。Bot 可用受限指令提交产物，兼容旧版 JSON。仓库读取沿用原有授权，写入、实测和人工审批仍按原流程执行。关闭后仅使用 JSON。')}
      change={enabled => {
        const saved = saveCodeMode(workflowId, enabled)
        setFailed(!saved)
        if (saved) setCodeMode(enabled)
      }} />
    <Toggle label={t('并行执行独立节点')} value={settings.parallel} change={parallel => save({ parallel })}
      desc={t('默认关闭。仅无关联仓库、同一批次的独立只读节点可并行，最多 2 个。只支持 OpenAI 协议的 Grok 和自定义直连 API，需提问或审批的节点仍按顺序执行。')} />
    <Field id="collab-device-limit" label={t('本机执行并发上限')}
      description={t('默认 2 个。适用于本机各编排流的 Bot 调用、交付和验证，下一次执行生效。')}>
      <OptionSelect id="collab-device-limit" value={String(limits.device)}
        onChange={value => save({ limit: value === '1' ? 1 : 2 })}
        options={[{ value: '1', label: '1' }, { value: '2', label: '2' }]} />
    </Field>
    <Field id="collab-flow-limit" label={t('此编排流并发上限')}
      description={t('默认继承本机上限。下一次执行最多同时运行 {0} 个任务。', settings.limit)}>
      <OptionSelect id="collab-flow-limit" value={String(limits.flow)}
        onChange={value => save({ flowLimit: value === '1' ? 1 : value === '2' ? 2 : 'inherit' })}
        options={[{ value: 'inherit', label: t('继承本机') }, { value: '1', label: '1' }, { value: '2', label: '2' }]} />
    </Field>
    <Field id="collab-busy-retries" label={t('并发繁忙重试次数')}
      description={t('默认 0 次。只读分支在模型调用前遇到本机容量不足时生效。')}>
      <OptionSelect id="collab-busy-retries" value={String(retries.busyRetries)}
        onChange={value => save({ busyRetries: Number(value) })} options={retryOptions} />
    </Field>
    <Field id="collab-replay-retries" label={t('断线后查询原结果次数')}
      description={t('默认 0 次。普通节点断线时只查询本机原轮次，不重新调用模型或重复写入。')}>
      <OptionSelect id="collab-replay-retries" value={String(retries.replayRetries)}
        onChange={value => save({ replayRetries: Number(value) })} options={retryOptions} />
    </Field>
    {failed && <ErrorLine message={t('保存失败，请检查本机存储权限。')} />}
  </>
}

const retryOptions = ['0', '1', '2', '3'].map(value => ({ label: value, value }))
