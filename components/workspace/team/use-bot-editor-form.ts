import { useEffect, useState } from 'react'
import { normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { normalizeBotConfig } from '@/lib/cloud/bot-skills-catalog'
import { BOT_BLUEPRINTS, type BotBlueprint } from '@/lib/cloud/bot-templates'
import type { BotConfig, BotCustomSkill, BotEngine, BotReasoningEffort, BotRole, BotTriggerMode, TeamActor } from '@/lib/cloud/types'
import { BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import type { BotDraft } from '@/lib/mygo-automation'

export interface BotFormState {
  capabilities?: BotConfig['capabilities']
  name: string
  roleLabel: string
  botRole: BotRole
  botEngine: BotEngine
  modelOverride: string
  reasoningEffort?: BotReasoningEffort
  customCommand: string
  triggerMode: BotTriggerMode
  prompt: string
  builtinSkillIds: string[]
  customSkills: BotCustomSkill[]
  activeBlueprintId?: string
}

interface TouchedFields {
  name: boolean
  roleLabel: boolean
  prompt: boolean
}

const CLEAN_TOUCHED: TouchedFields = { name: false, roleLabel: false, prompt: false }

function buildInitialState(bot?: TeamActor): BotFormState {
  if (bot) {
    const role = bot.botRole ?? 'planner'
    return {
      activeBlueprintId: bot.botConfig?.slotKey && 'slot-' + bot.botConfig.slotKey,
      name: bot.displayName,
      capabilities: bot.botConfig?.capabilities,
      roleLabel: bot.botConfig?.roleLabel ?? '',
      botRole: role,
      botEngine: bot.botEngine ?? BOT_ROLE_PRESETS[role].defaultEngine,
      modelOverride: bot.botConfig?.modelOverride ?? '',
      reasoningEffort: bot.botConfig?.reasoningEffort,
      customCommand: bot.botConfig?.customCommand ?? '',
      triggerMode: bot.triggerMode ?? 'manual',
      prompt: bot.botPrompt ?? BOT_ROLE_PRESETS[role].defaultPrompt,
      builtinSkillIds: [...(bot.botConfig?.builtinSkillIds ?? [])],
      customSkills: [...(bot.botConfig?.customSkills ?? [])],
    }
  }
  const starter = BOT_BLUEPRINTS[0]
  return {
    activeBlueprintId: starter.id,
    name: starter.defaultName,
    roleLabel: starter.roleLabel ?? '',
    botRole: starter.botRole,
    botEngine: starter.botEngine,
    modelOverride: '',
    reasoningEffort: undefined,
    customCommand: '',
    triggerMode: 'manual',
    prompt: starter.defaultPrompt,
    builtinSkillIds: [...starter.builtinSkillIds],
    customSkills: [],
  }
}

export function useBotEditorForm(open: boolean, bot?: TeamActor) {
  const [form, setForm] = useState<BotFormState>(() => buildInitialState(bot))
  const [touched, setTouched] = useState<TouchedFields>(CLEAN_TOUCHED)
  const [undoSnapshot, setUndoSnapshot] = useState<{ form: BotFormState; touched: TouchedFields }>()

  useEffect(() => {
    if (!open) return
    setForm(buildInitialState(bot))
    setTouched(CLEAN_TOUCHED)
    setUndoSnapshot(undefined)
  }, [open, bot])

  function patch(partial: Partial<BotFormState>): void {
    setForm(prev => ({ ...prev, ...partial }))
  }

  function changeName(name: string): void {
    setTouched(prev => ({ ...prev, name: true }))
    patch({ name })
  }

  function changeRoleLabel(roleLabel: string): void {
    setTouched(prev => ({ ...prev, roleLabel: true }))
    patch({ roleLabel })
  }

  function changePrompt(prompt: string): void {
    setTouched(prev => ({ ...prev, prompt: true }))
    patch({ prompt })
  }

  function changeModelOverride(modelOverride: string): void {
    setForm(prev => ({
      ...prev,
      modelOverride,
      reasoningEffort: normalizeReasoningEffortForModel(prev.botEngine, modelOverride.trim(), prev.reasoningEffort),
    }))
  }

  function changeReasoningEffort(reasoningEffort?: BotReasoningEffort): void {
    patch({ reasoningEffort })
  }

  function applyBlueprint(bp: BotBlueprint): void {
    setForm(prev => {
      const nextModel = bp.botEngine === prev.botEngine ? prev.modelOverride : ''
      return {
        ...prev,
        activeBlueprintId: bp.id,
        botRole: bp.botRole,
        roleLabel: bp.roleLabel ?? '',
        name: bot ? prev.name : bp.defaultName,
        botEngine: bp.botEngine,
        modelOverride: nextModel,
        reasoningEffort: normalizeReasoningEffortForModel(bp.botEngine, nextModel.trim(), prev.reasoningEffort),
        builtinSkillIds: [...bp.builtinSkillIds],
        prompt: bp.defaultPrompt,
      }
    })
    setTouched(CLEAN_TOUCHED)
  }

  function selectRole(role: BotRole): void {
    if (bot) {
      patch({ botRole: role, activeBlueprintId: undefined })
      return
    }
    const preset = BOT_ROLE_PRESETS[role]
    setForm(prev => ({
      ...prev,
      botRole: role,
      activeBlueprintId: undefined,
      name: touched.name ? prev.name : preset.defaultName,
      roleLabel: touched.roleLabel ? prev.roleLabel : preset.label,
      botEngine: touched.name || touched.prompt ? prev.botEngine : preset.defaultEngine,
      prompt: touched.prompt ? prev.prompt : preset.defaultPrompt,
    }))
  }

  function selectEngine(engine: BotEngine): void {
    setForm(prev => {
      const nextModel = engine === prev.botEngine ? prev.modelOverride : ''
      return {
        ...prev,
        botEngine: engine,
        modelOverride: nextModel,
        reasoningEffort: normalizeReasoningEffortForModel(engine, nextModel.trim(), prev.reasoningEffort),
      }
    })
  }

  function addCustomSkill(skill: BotCustomSkill): void {
    setForm(prev => {
      const exists = prev.customSkills.some(item =>
        item.id === skill.id
        || (Boolean(skill.repo && skill.skillId) && item.repo === skill.repo && item.skillId === skill.skillId),
      )
      if (exists) return prev
      return { ...prev, customSkills: [...prev.customSkills, skill] }
    })
  }

  function removeCustomSkill(id: string): void {
    setForm(prev => ({
      ...prev,
      customSkills: prev.customSkills.filter(item => item.id !== id),
    }))
  }

  function applyAiDraft(draft: BotDraft): void {
    setUndoSnapshot({ form, touched })
    setForm(prev => {
      const nextEngine = draft.botEngine as BotEngine
      const nextModel = nextEngine === prev.botEngine ? prev.modelOverride : ''
      return {
        ...prev,
        activeBlueprintId: undefined,
        name: draft.displayName,
        roleLabel: draft.roleLabel,
        botRole: draft.botRole as BotRole,
        botEngine: nextEngine,
        modelOverride: nextModel,
        reasoningEffort: normalizeReasoningEffortForModel(nextEngine, nextModel.trim(), prev.reasoningEffort),
        triggerMode: draft.triggerMode === 'auto' ? 'auto' : 'manual',
        builtinSkillIds: [...draft.skillIds],
        prompt: draft.botPrompt,
      }
    })
    setTouched(CLEAN_TOUCHED)
  }

  function undoAiDraft(): void {
    if (!undoSnapshot) return
    setForm(undoSnapshot.form)
    setTouched(undoSnapshot.touched)
    setUndoSnapshot(undefined)
  }

  const currentConfig: BotConfig | undefined = normalizeBotConfig({
    slotKey: BOT_BLUEPRINTS.find(bp => bp.id === form.activeBlueprintId)?.slotKey,
    roleLabel: form.roleLabel,
    modelOverride: form.modelOverride,
    reasoningEffort: form.reasoningEffort,
    customCommand: form.customCommand,
    builtinSkillIds: form.builtinSkillIds,
    customSkills: form.customSkills,
    capabilities: form.capabilities,
  })

  const matchedBlueprint = form.activeBlueprintId
    ? BOT_BLUEPRINTS.find(item => item.id === form.activeBlueprintId)
    : undefined
  const defaultPrompt = matchedBlueprint?.defaultPrompt ?? BOT_ROLE_PRESETS[form.botRole].defaultPrompt
  const dirty = JSON.stringify(form) !== JSON.stringify(buildInitialState(bot))

  return {
    form,
    dirty,
    patch,
    currentConfig,
    defaultPrompt,
    promptModified: form.prompt.trim() !== defaultPrompt.trim(),
    canUndo: !!undoSnapshot,
    changeName,
    changeRoleLabel,
    changePrompt,
    changeModelOverride,
    changeReasoningEffort,
    applyBlueprint,
    selectRole,
    selectEngine,
    addCustomSkill,
    removeCustomSkill,
    applyAiDraft,
    undoAiDraft,
  }
}
