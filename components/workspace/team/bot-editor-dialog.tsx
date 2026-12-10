'use client'

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { BotEngine, BotRole, BotTriggerMode, SaveBotInput, TeamActor } from '../../../lib/cloud/types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from '../../../lib/cloud/workflow-templates'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { Spinner } from '../../ui/spinner'
import { Textarea } from '../../ui/textarea'

const roleOptions = [
  { value: 'planner', label: '需求分析 Bot（拆解方案与子任务）' },
  { value: 'coder', label: '编码 Bot（Worktree 改代码）' },
  { value: 'verifier', label: '测试验收 Bot（跑校验并核对）' },
  { value: 'custom', label: '自定义 Bot' },
]

const engineOptions = Object.entries(BOT_ENGINE_LABELS).map(([value, label]) => ({ value, label }))
const triggerOptions = [
  { value: 'manual', label: '手动确认触发（指派后点执行）' },
  { value: 'auto', label: '状态流转自动唤醒' },
]

export function BotEditorDialog({ open, teamId, bot, onSave, onClose }: {
  open: boolean
  teamId: number
  bot?: TeamActor
  onSave: (input: SaveBotInput) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [botRole, setBotRole] = useState<BotRole>('planner')
  const [botEngine, setBotEngine] = useState<BotEngine>('codex')
  const [triggerMode, setTriggerMode] = useState<BotTriggerMode>('manual')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const role = bot?.botRole ?? 'planner'
    setName(bot?.displayName ?? BOT_ROLE_PRESETS[role].defaultName)
    setBotRole(role)
    setBotEngine(bot?.botEngine ?? BOT_ROLE_PRESETS[role].defaultEngine)
    setTriggerMode(bot?.triggerMode ?? 'manual')
    setPrompt(bot?.botPrompt ?? BOT_ROLE_PRESETS[role].defaultPrompt)
    setError('')
  }, [open, bot])

  function applyPreset(role: BotRole): void {
    const preset = BOT_ROLE_PRESETS[role]
    setBotRole(role)
    if (!bot) setName(preset.defaultName)
    setBotEngine(preset.defaultEngine)
    setPrompt(preset.defaultPrompt)
  }

  function selectRole(role: BotRole): void {
    if (bot) {
      setBotRole(role)
      return
    }
    applyPreset(role)
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      await onSave({
        id: bot?.id,
        teamId,
        displayName: name,
        botRole,
        botEngine,
        botPrompt: prompt,
        triggerMode,
        enabled: bot?.enabled ?? true,
      })
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{bot ? '编辑 Bot 机器' : '新建 Bot 机器'}</DialogTitle>
          <DialogDescription>由管理员配置团队 Bot 的角色、执行引擎与规则，可直接在需求与编排流中指派。</DialogDescription>
        </DialogHeader>
        <form onSubmit={e => void submit(e)}>
          <DialogBody className="space-y-3.5">
            {!bot && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted">快速模板：</span>
                {(['planner', 'coder', 'verifier'] as BotRole[]).map(role => (
                  <Button key={role} type="button" size="xs"
                    variant={botRole === role ? 'secondary' : 'outline'}
                    onClick={() => applyPreset(role)}>
                    {BOT_ROLE_PRESETS[role].label}
                  </Button>
                ))}
              </div>
            )}
            <Field id="bot-name" label="Bot 名称" required>
              <Input id="bot-name" required placeholder="例如 前端编码 Bot"
                value={name} onChange={e => setName(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="bot-role" label="职责角色">
                <OptionSelect id="bot-role" className="w-full" value={botRole} options={roleOptions}
                  onChange={v => selectRole(v as BotRole)} />
              </Field>
              <Field id="bot-engine" label="执行引擎">
                <OptionSelect id="bot-engine" className="w-full" value={botEngine} options={engineOptions}
                  onChange={v => setBotEngine(v as BotEngine)} />
              </Field>
            </div>
            <Field id="bot-trigger" label="触发方式" description="二期接入本机 Railmark Runner 后按此方式领单。">
              <OptionSelect id="bot-trigger" className="w-full" value={triggerMode} options={triggerOptions}
                onChange={v => setTriggerMode(v as BotTriggerMode)} />
            </Field>
            <Field id="bot-prompt" label="执行规则（Prompt）" description="声明这个 Bot 只负责什么，不能越权做什么。">
              <Textarea id="bot-prompt" rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} />
            </Field>
            <ErrorLine message={error} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spinner />}{bot ? '保存 Bot' : '创建 Bot'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
