'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Channel } from 'mygo-runtime'
import { create } from 'zustand'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { syncLocalStarterEnginesFromTools } from '@/lib/cloud/starter-engine'
import { Automation, type LauncherEnvironment, type LauncherInstallEvent, type LauncherToolStatus } from '@/lib/mygo-automation'
import { readableError } from '@/lib/utils'

export const LAUNCHER_COMPLETED_KEY = 'railmark.launcher.completed.v1'

export type ToolRunStatus = 'uninstalled' | 'queued' | 'installing' | 'failed' | 'ready'
export type LauncherStep = 'ai' | 'api' | 'extensions'

export interface ToolRuntime {
  status: ToolRunStatus
  percent: number
  message: string
  logs: string[]
  binaryPath?: string
  model?: string
  installable: boolean
  needsPerm?: boolean
}

export const PRIMARY_IDS = ['claude', 'codex'] as const
export const RUNNER_IDS = ['gemini', 'antigravity', 'cursor', 'opencode', 'pi'] as const
export const EXTENSION_IDS = ['ego', 'playwright', 'dingtalk', 'cua'] as const
export const FOUNDATION_IDS = ['git', 'node', 'postgres', 'mysql', 'sqlite', 'mcp'] as const

export const TOOL_SIZE_MB: Record<string, number> = {
  claude: 180, codex: 110, ego: 140, playwright: 210, dingtalk: 18, cua: 65,
}

export function hasCompletedLauncher(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(LAUNCHER_COMPLETED_KEY) === '1'
  } catch {
    return false
  }
}

export function markLauncherCompleted(): void {
  try {
    window.localStorage.setItem(LAUNCHER_COMPLETED_KEY, '1')
  } catch {}
}

interface LauncherModalStore {
  open: boolean
  openerId: string | null
  openLauncher: (openerId?: string | null) => void
  closeLauncher: () => void
}

export const useLauncherModal = create<LauncherModalStore>(set => ({
  open: false,
  openerId: null,
  openLauncher: (openerId = null) => set({ open: true, openerId }),
  closeLauncher: () => set({ open: false }),
}))

export function openFirstRunLauncher(): void {
  const activeId = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
    ? document.activeElement.id || null
    : null
  useLauncherModal.getState().openLauncher(activeId)
}

function initialRuntime(): Record<string, ToolRuntime> {
  const map: Record<string, ToolRuntime> = {}
  for (const id of [...PRIMARY_IDS, ...RUNNER_IDS, ...EXTENSION_IDS, ...FOUNDATION_IDS]) {
    const ideOnly = id === 'antigravity' || id === 'cursor'
    map[id] = {
      status: 'uninstalled',
      percent: 0,
      message: '',
      logs: [],
      installable: !ideOnly && !FOUNDATION_IDS.includes(id as typeof FOUNDATION_IDS[number]),
      needsPerm: false,
    }
  }
  return map
}

function mergeEnv(prev: Record<string, ToolRuntime>, tools: LauncherToolStatus[]): Record<string, ToolRuntime> {
  const next = { ...prev }
  for (const item of tools) {
    const current = next[item.id]
    if (current?.status === 'installing' || current?.status === 'queued') continue
    next[item.id] = {
      status: item.available ? 'ready' : current?.status === 'failed' ? 'failed' : 'uninstalled',
      percent: item.available ? 100 : current?.percent ?? 0,
      message: item.available ? '' : current?.message ?? '',
      logs: current?.logs ?? [],
      binaryPath: item.binaryPath,
      model: item.model,
      installable: item.installable,
      needsPerm: item.needsPerm,
    }
  }
  return next
}

export function useLauncherState(onToolInstalled?: () => void) {
  const [step, setStep] = useState<LauncherStep>('ai')
  const [platform, setPlatform] = useState('darwin')
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState('')
  const [tools, setTools] = useState<Record<string, ToolRuntime>>(initialRuntime)
  const [selectedCaps, setSelectedCaps] = useState<Set<string>>(() => new Set<string>())
  const toolsRef = useRef<Record<string, ToolRuntime>>(tools)
  useEffect(() => { toolsRef.current = tools }, [tools])
  const [logTarget, setLogTarget] = useState<string | null>(null)
  const logTriggerRef = useRef<HTMLElement | null>(null)
  const channelsRef = useRef<Map<string, Channel<LauncherInstallEvent>>>(new Map())
  const batchRef = useRef<{ active: boolean; ids: string[] }>({ active: false, ids: [] })
  const cancelledRef = useRef<Set<string>>(new Set())

  const applyEnv = useCallback((env: LauncherEnvironment) => {
    setPlatform(env.platform || 'darwin')
    const merged = mergeEnv(toolsRef.current, env.tools || [])
    toolsRef.current = merged
    setTools(merged)
    if (isDesktopRuntime()) void syncLocalStarterEnginesFromTools(merged).catch(() => {})
    setSelectedCaps(prev => {
      const next = new Set(prev)
      for (const item of env.tools || []) {
        if ((item.available || !item.installable) && next.has(item.id)) next.delete(item.id)
      }
      return next
    })
  }, [])

  const recheck = useCallback(async () => {
    if (!isDesktopRuntime()) return
    setScanning(true)
    setScanError('')
    try {
      applyEnv(await Automation.launcherEnvironment())
    } catch (err) {
      setScanError(readableError(err))
    } finally {
      setScanning(false)
    }
  }, [applyEnv])

  useEffect(() => {
    void recheck()
    const channels = channelsRef.current
    return () => {
      batchRef.current.active = false
      channels.forEach(ch => ch.close())
      channels.clear()
    }
  }, [recheck])

  const installSingle = useCallback(async (id: string): Promise<boolean> => {
    cancelledRef.current.delete(id)
    setTools(prev => ({
      ...prev,
      [id]: { ...prev[id]!, status: 'installing', percent: Math.max(prev[id]?.percent || 0, 8), message: '', logs: [`$ install ${id}`] },
    }))
    const channel = new Channel<LauncherInstallEvent>(ev => {
      if (cancelledRef.current.has(id)) return
      setTools(prev => {
        const cur = prev[id]
        if (!cur || cur.status !== 'installing') return prev
        const line = ev.line?.trim()
        const logs = line ? [...cur.logs.slice(-60), line] : cur.logs
        return {
          ...prev,
          [id]: { ...cur, percent: Math.max(cur.percent, Math.min(99, ev.percent || cur.percent)), message: line || cur.message, logs },
        }
      })
    })
    channelsRef.current.set(id, channel)
    try {
      const result = await Automation.installLauncherTool(id, channel)
      if (cancelledRef.current.has(id)) return false
      const ok = Boolean(result?.available)
      const updated = {
        ...toolsRef.current,
        [id]: {
          ...toolsRef.current[id]!,
          status: ok ? 'ready' as const : 'failed' as const,
          percent: ok ? 100 : toolsRef.current[id]?.percent || 42,
          binaryPath: result?.binaryPath,
          model: result?.model,
          needsPerm: result?.needsPerm,
        },
      }
      toolsRef.current = updated
      setTools(updated)
      if (ok) {
        setSelectedCaps(prev => { const next = new Set(prev); next.delete(id); return next })
        if (isDesktopRuntime()) void syncLocalStarterEnginesFromTools(updated).catch(() => {})
        onToolInstalled?.()
      }
      return ok
    } catch (err) {
      if (cancelledRef.current.has(id)) return false
      const msg = readableError(err)
      setTools(prev => ({
        ...prev,
        [id]: { ...prev[id]!, status: 'failed', percent: prev[id]?.percent || 42, message: msg, logs: [...(prev[id]?.logs ?? []), msg] },
      }))
      return false
    } finally {
      channelsRef.current.delete(id)
    }
  }, [onToolInstalled])

  const cancelInstall = useCallback((id: string) => {
    cancelledRef.current.add(id)
    channelsRef.current.get(id)?.close()
    channelsRef.current.delete(id)
    void (Automation as { cancelLauncherInstall?: (toolID: string) => Promise<void> }).cancelLauncherInstall?.(id)?.catch(() => {})
    if (batchRef.current.active && batchRef.current.ids.includes(id)) {
      batchRef.current.active = false
      setTools(prev => {
        const next = { ...prev }
        for (const qid of batchRef.current.ids) {
          if (next[qid]?.status === 'queued') next[qid] = { ...next[qid]!, status: 'uninstalled', percent: 0, message: '' }
        }
        return next
      })
    }
    setTools(prev => ({ ...prev, [id]: { ...prev[id]!, status: 'uninstalled', percent: 0, message: '' } }))
    setLogTarget(cur => cur === id ? null : cur)
  }, [])

  const runBatch = useCallback(async (ids: string[]): Promise<boolean> => {
    if (!ids.length) return false
    batchRef.current = { active: true, ids }
    setTools(prev => {
      const next = { ...prev }
      for (const id of ids) next[id] = { ...next[id]!, status: 'queued', percent: 0, message: '' }
      return next
    })
    let allOk = true
    for (const id of ids) {
      if (!batchRef.current.active) {
        allOk = false
        break
      }
      const ok = await installSingle(id)
      if (!ok) allOk = false
    }
    const completed = batchRef.current.active && allOk
    batchRef.current = { active: false, ids: [] }
    return completed
  }, [installSingle])

  const toggleCap = useCallback((id: string) => {
    const rt = tools[id]
    if (!rt?.installable || rt.status === 'ready' || rt.status === 'installing' || rt.status === 'queued') return
    setSelectedCaps(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [tools])

  const openLog = useCallback((id: string, trigger?: HTMLElement | null) => {
    logTriggerRef.current = trigger ?? null
    setLogTarget(id)
  }, [])

  const closeLog = useCallback((restoreFocus = false) => {
    setLogTarget(null)
    if (restoreFocus) requestAnimationFrame(() => logTriggerRef.current?.focus({ preventScroll: true }))
  }, [])

  const openExternal = useCallback(async (target: string) => {
    try { await Automation.openLauncherExternal(target) } catch {}
  }, [])

  return {
    step, setStep, platform, scanning, scanError, tools, selectedCaps, logTarget,
    recheck, installSingle, cancelInstall, runBatch, toggleCap, openLog, closeLog, openExternal,
  }
}
