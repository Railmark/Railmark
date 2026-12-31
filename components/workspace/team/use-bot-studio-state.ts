'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { generateBotDraftClient, type BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { BOT_BLUEPRINTS, BOT_ENGINE_ORDER, type BotBlueprint } from '@/lib/cloud/bot-templates'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { BotEngine, BotRole, BotTriggerMode, SaveBotInput, TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import {
  blueprintToDraft,
  botToDraft,
  buildFallbackPolish,
  draftToBotConfig,
  isDraftEqual,
  type BotStudioDraft,
  type PolishState,
} from './bot-studio-drafts'

export { blueprintToDraft, botToDraft, draftToBotConfig, isDraftEqual, type BotStudioDraft }
export interface StudioPolishState extends PolishState { fallbackNotice?: string }

export function useBotStudioState({
  teamId, bots, activeBot, isAdmin, runnerSnapshot, saveBot, toggleSquadActor, onSelectBot,
}: {
  teamId: number
  bots: TeamActor[]
  activeBot?: TeamActor
  isAdmin: boolean
  runnerSnapshot: BotRunnerSnapshot
  saveBot: (input: SaveBotInput) => Promise<number>
  toggleSquadActor: (squadId: number, actorId: number, add: boolean) => Promise<void>
  onSelectBot: (id: number) => void
}) {
  const [draftsById, setDraftsById] = useState<Record<number, BotStudioDraft>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [composingCreate, setComposingCreate] = useState(false)
  const [hasPausedCreateDraft, setHasPausedCreateDraft] = useState(false)
  const [activeBlueprintId, setActiveBlueprintId] = useState(BOT_BLUEPRINTS[0].id)
  const [createDraft, setCreateDraft] = useState<BotStudioDraft>(() => blueprintToDraft(BOT_BLUEPRINTS[0]))
  const [initialSquadIds, setInitialSquadIds] = useState<number[]>([])
  const [pendingSquads, setPendingSquads] = useState<Record<number, number[]>>({})
  const [aiGoal, setAiGoal] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiPrevDraft, setAiPrevDraft] = useState<BotStudioDraft | null>(null)
  const [polishState, setPolishState] = useState<StudioPolishState | null>(null)
  const noticeTimer = useRef<number | undefined>(undefined)
  const creating = useRef(false)
  const aiRequest = useRef(0)
  const polishRequest = useRef(0)

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg)
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2200)
  }, [])

  const dirtyBotIds = useMemo(() => {
    const ids = new Set<number>()
    for (const bot of bots) {
      const d = draftsById[bot.id]
      if (d && !isDraftEqual(d, botToDraft(bot))) ids.add(bot.id)
    }
    return ids
  }, [bots, draftsById])

  const hasAnyDirty = dirtyBotIds.size > 0
  const blueprint = BOT_BLUEPRINTS.find(item => item.id === activeBlueprintId) ?? BOT_BLUEPRINTS[0]
  const createDirty = hasPausedCreateDraft && (initialSquadIds.length > 0 || Boolean(aiGoal.trim())
    || !isDraftEqual(createDraft, blueprintToDraft(blueprint)))
  const getDraftFor = useCallback((bot: TeamActor) => draftsById[bot.id] ?? botToDraft(bot), [draftsById])

  const patchBotDraft = useCallback((bot: TeamActor, patch: Partial<BotStudioDraft>) => {
    setDraftsById(prev => {
      const next = { ...(prev[bot.id] ?? botToDraft(bot)), ...patch }
      if (isDraftEqual(next, botToDraft(bot))) {
        const rest = { ...prev }
        delete rest[bot.id]
        return rest
      }
      return { ...prev, [bot.id]: next }
    })
  }, [])

  const persistDraft = useCallback(async (bot: TeamActor, draft: BotStudioDraft) => {
    await saveBot({
      id: bot.id, teamId, displayName: draft.name.trim(), botRole: draft.botRole,
      botEngine: draft.botEngine, botPrompt: draft.prompt, botConfig: draftToBotConfig(draft),
      triggerMode: draft.triggerMode, enabled: bot.enabled,
    })
  }, [saveBot, teamId])

  const saveBotDraft = useCallback(async (bot: TeamActor) => {
    const draft = draftsById[bot.id]
    if (!isAdmin || saving || !draft) return
    if (!draft.name.trim()) { setError(t('Bot 名称不能为空')); return }
    setSaving(true); setError('')
    try {
      await persistDraft(bot, draft)
      setDraftsById(prev => { const next = { ...prev }; delete next[bot.id]; return next })
      flashNotice(t('已保存「{0}」的配置修改', draft.name.trim()))
    } catch (problem) { setError(readableError(problem)) } finally { setSaving(false) }
  }, [isAdmin, saving, draftsById, persistDraft, flashNotice])

  const saveAllDrafts = useCallback(async () => {
    const targets = bots.filter(b => dirtyBotIds.has(b.id))
    if (!isAdmin || saving || !targets.length) return
    if (targets.some(b => !draftsById[b.id]?.name.trim())) { setError(t('Bot 名称不能为空')); return }
    setSaving(true); setError('')
    try {
      for (const bot of targets) {
        await persistDraft(bot, draftsById[bot.id])
      }
      setDraftsById({})
      flashNotice(t('已保存全部 {0} 台 Bot 修改', targets.length))
    } catch (problem) { setError(readableError(problem)) } finally { setSaving(false) }
  }, [isAdmin, saving, bots, dirtyBotIds, draftsById, persistDraft, flashNotice])

  const discardBotDraft = useCallback((botId: number) => {
    setDraftsById(prev => { const next = { ...prev }; delete next[botId]; return next })
  }, [])

  const duplicateBot = useCallback(async (bot: TeamActor) => {
    if (!isAdmin || saving) return
    const draft = draftsById[bot.id] ?? botToDraft(bot)
    const rawBase = (draft.name.trim() || bot.displayName).replace(/\s+(?:副本|Copy)(?:\s+\d+)?$/i, '').trim()
    const taken = new Set(bots.map(b => b.displayName.trim()))
    let nextName = t('{0} 副本', rawBase)
    for (let n = 2; taken.has(nextName); n += 1) nextName = t('{0} 副本 {1}', rawBase, n)
    setSaving(true); setError('')
    try {
      const id = await saveBot({
        teamId, displayName: nextName,
        botRole: draft.botRole, botEngine: draft.botEngine, botPrompt: draft.prompt,
        botConfig: draftToBotConfig({ ...draft, slotKey: undefined, capabilities: undefined }), triggerMode: draft.triggerMode, enabled: true,
      })
      if (useTeamStore.getState().activeTeamId === teamId) onSelectBot(id)
      flashNotice(t('已复制副本'))
    } catch (problem) { setError(readableError(problem)) } finally { setSaving(false) }
  }, [isAdmin, saving, bots, draftsById, saveBot, teamId, onSelectBot, flashNotice])

  const startCreate = useCallback((blueprintId?: string) => {
    if (blueprintId) {
      const bp = BOT_BLUEPRINTS.find(item => item.id === blueprintId) ?? BOT_BLUEPRINTS[0]
      setActiveBlueprintId(bp.id); setCreateDraft(blueprintToDraft(bp)); setAiGoal(''); setAiPrevDraft(null)
    }
    setComposingCreate(true); setHasPausedCreateDraft(true)
  }, [])

  const discardCreate = useCallback(() => {
    aiRequest.current += 1
    setAiBusy(false)
    setComposingCreate(false); setHasPausedCreateDraft(false)
    setActiveBlueprintId(BOT_BLUEPRINTS[0].id); setCreateDraft(blueprintToDraft(BOT_BLUEPRINTS[0]))
    setInitialSquadIds([]); setAiGoal(''); setAiPrevDraft(null)
  }, [])

  const applyBlueprint = useCallback((bp: BotBlueprint) => {
    setActiveBlueprintId(bp.id); setCreateDraft(blueprintToDraft(bp)); setAiPrevDraft(null)
  }, [])

  const runAiDraft = useCallback(async () => {
    if (!aiGoal.trim() || aiBusy || saving) return
    const request = ++aiRequest.current
    setAiBusy(true); setError('')
    try {
      const provider = runnerSnapshot.runners.find(r => r.available && r.canAssist)?.id ?? 'offline'
      const { draft } = await generateBotDraftClient({
        provider, goal: aiGoal, currentName: createDraft.name, currentPrompt: createDraft.prompt,
        runners: runnerSnapshot.runners, directProviders: runnerSnapshot.directProviders,
      })
      if (request !== aiRequest.current || useTeamStore.getState().activeTeamId !== teamId) return
      setAiPrevDraft(createDraft)
      const nextRole: BotRole = (['planner', 'coder', 'verifier', 'custom'] as const).includes(draft.botRole as BotRole)
        ? (draft.botRole as BotRole) : createDraft.botRole
      const nextEngine: BotEngine = BOT_ENGINE_ORDER.includes(draft.botEngine as BotEngine)
        ? (draft.botEngine as BotEngine) : createDraft.botEngine
      const nextTrigger: BotTriggerMode = draft.triggerMode === 'auto' || draft.triggerMode === 'manual'
        ? draft.triggerMode : createDraft.triggerMode
      setCreateDraft(prev => ({
        ...prev, name: draft.displayName || prev.name, botRole: nextRole,
        roleLabel: draft.roleLabel || prev.roleLabel, botEngine: nextEngine,
        triggerMode: nextTrigger,
        builtinSkillIds: draft.skillIds?.length ? draft.skillIds : prev.builtinSkillIds,
        prompt: draft.botPrompt || prev.prompt,
      }))
      flashNotice(t('AI 已根据目标填充草案配置'))
    } catch (problem) {
      if (request === aiRequest.current) setError(readableError(problem))
    } finally {
      if (request === aiRequest.current) setAiBusy(false)
    }
  }, [aiGoal, aiBusy, saving, runnerSnapshot, createDraft, flashNotice, teamId])

  const attachSquads = useCallback(async (botId: number, squadIds: number[]) => {
    const remaining: number[] = []
    for (const squadId of squadIds) {
      if (useTeamStore.getState().activeTeamId !== teamId) return
      try { await toggleSquadActor(squadId, botId, true) } catch { remaining.push(squadId) }
    }
    setPendingSquads(current => ({ ...current, [botId]: remaining }))
  }, [teamId, toggleSquadActor])

  const retrySquads = useCallback(async (botId: number) => {
    if (!isAdmin || saving || !pendingSquads[botId]?.length) return
    setSaving(true)
    try { await attachSquads(botId, pendingSquads[botId]) } finally { setSaving(false) }
  }, [isAdmin, saving, pendingSquads, attachSquads])

  const submitCreate = useCallback(async () => {
    if (!isAdmin || saving || creating.current || aiBusy || !createDraft.name.trim()) return
    creating.current = true
    setSaving(true); setError('')
    try {
      const id = await saveBot({
        teamId, displayName: createDraft.name.trim(), botRole: createDraft.botRole,
        botEngine: createDraft.botEngine, botPrompt: createDraft.prompt,
        botConfig: draftToBotConfig(createDraft), triggerMode: createDraft.triggerMode, enabled: true,
      })
      discardCreate()
      if (useTeamStore.getState().activeTeamId !== teamId) return
      onSelectBot(id)
      flashNotice(t('已创建并启用 Bot「{0}」', createDraft.name.trim()))
      if (initialSquadIds.length) await attachSquads(id, initialSquadIds)
    } catch (problem) { setError(readableError(problem)) } finally { creating.current = false; setSaving(false) }
  }, [isAdmin, saving, aiBusy, createDraft, saveBot, teamId, initialSquadIds, attachSquads, onSelectBot, discardCreate, flashNotice])

  const runAiPolish = useCallback(async (bot: TeamActor) => {
    if (polishState?.botId === bot.id && polishState.loading) return
    const reqId = ++polishRequest.current
    const draft = draftsById[bot.id] ?? botToDraft(bot)
    setPolishState({ botId: bot.id, loading: true, summary: '', beforeSnippet: '', afterPrompt: '' })
    const isCurrent = () => reqId === polishRequest.current && useTeamStore.getState().activeTeamId === teamId
    try {
      const provider = runnerSnapshot.runners.find(r => r.available && r.canAssist)?.id ?? 'offline'
      if (provider !== 'offline') {
        const { draft: res } = await generateBotDraftClient({
          provider, goal: t('润色以下执行规则，使其条款清晰、补齐源码证据与最小化改动红线'),
          currentName: draft.name, currentPrompt: draft.prompt,
          runners: runnerSnapshot.runners, directProviders: runnerSnapshot.directProviders,
        })
        if (!isCurrent()) return
        const firstLine = draft.prompt.split('\n').find(l => l.trim() && !l.trim().startsWith('#'))?.trim() ?? ''
        setPolishState({
          botId: bot.id, loading: false, summary: res.rationale || t('已优化条款结构与验证闭环。'),
          beforeSnippet: firstLine || t('原执行规则'), afterPrompt: res.botPrompt || draft.prompt,
        })
        return
      }
      if (isCurrent()) setPolishState({ botId: bot.id, loading: false, ...buildFallbackPolish(draft) })
    } catch {
      if (isCurrent()) {
        setPolishState({
          botId: bot.id, loading: false, ...buildFallbackPolish(draft),
          fallbackNotice: t('AI 引擎暂不可用，已生成本地结构化建议'),
        })
      }
    }
  }, [draftsById, polishState?.botId, polishState?.loading, runnerSnapshot, teamId])

  const applyPolish = useCallback((bot: TeamActor) => {
    if (!polishState || polishState.botId !== bot.id || !polishState.afterPrompt) return
    patchBotDraft(bot, { prompt: polishState.afterPrompt })
    setPolishState(null)
    flashNotice(t('已应用 AI 润色结果，可按 ⌘S 保存'))
  }, [polishState, patchBotDraft, flashNotice])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (!isAdmin || composingCreate || !hasAnyDirty) return
        e.preventDefault()
        if (activeBot && dirtyBotIds.has(activeBot.id)) void saveBotDraft(activeBot)
        else void saveAllDrafts()
      }
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasAnyDirty || createDirty) { e.preventDefault(); e.returnValue = '' }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('beforeunload', onBeforeUnload) }
  }, [isAdmin, composingCreate, hasAnyDirty, createDirty, activeBot, dirtyBotIds, saveBotDraft, saveAllDrafts])

  return {
    draftsById, dirtyBotIds, hasAnyDirty, saving, error, setError, notice, flashNotice,
    getDraftFor, patchBotDraft, saveBotDraft, saveAllDrafts, discardBotDraft,
    discardAllDrafts: () => setDraftsById({}), duplicateBot,
    composingCreate, hasPausedCreateDraft, activeBlueprintId, createDraft, setCreateDraft, createDirty, pendingSquads, retrySquads,
    initialSquadIds, setInitialSquadIds, aiGoal, setAiGoal, aiBusy, canUndoAi: Boolean(aiPrevDraft),
    startCreate, pauseCreate: () => { setComposingCreate(false); setHasPausedCreateDraft(true) },
    discardCreate, applyBlueprint, runAiDraft,
    undoAiDraft: () => { if (!aiPrevDraft) return; setCreateDraft(aiPrevDraft); setAiPrevDraft(null); flashNotice(t('已撤销 AI 自动填充')) },
    submitCreate, polishState, runAiPolish, applyPolish,
    dismissPolish: () => { polishRequest.current += 1; setPolishState(null) },
  }
}
