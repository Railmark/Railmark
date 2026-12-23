'use client'

import { mountAvatar, type MountedAvatar } from 'open-bot-avatar/dom'
import { fluffy } from 'open-bot-avatar/materials/fluffy'
import { glass } from 'open-bot-avatar/materials/glass'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BotAvatarConfig, BotAvatarMaterial, BotAvatarState } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import {
  getAvatarEyeColor,
  getRestingAvatarState,
  renderBotStaticSvg,
  resolveBotAvatar,
  toAvatarDefinition,
  type BotAvatarSeed,
} from './bot-avatar-presets'

function detectIsDarkTheme(): boolean {
  if (typeof document === 'undefined') return true
  const root = document.documentElement
  const attr = root.getAttribute('data-theme')
  if (attr === 'light') return false
  if (attr === 'dark') return true
  if (root.classList.contains('light')) return false
  if (root.classList.contains('dark')) return true
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function resolveMaterial(material: BotAvatarMaterial) {
  if (material === 'glass') return glass
  if (material === 'fluffy') return fluffy
  return 'flat' as const
}

export function BotCharacterAvatar({
  avatar,
  seed,
  mode = 'static',
  stateOverride,
  size = 30,
  followPointer = true,
  disabled = false,
  className,
}: {
  avatar?: BotAvatarConfig
  seed?: BotAvatarSeed
  mode?: 'static' | 'live'
  stateOverride?: BotAvatarState
  size?: number
  followPointer?: boolean
  disabled?: boolean
  className?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef<MountedAvatar | null>(null)
  const [isDark, setIsDark] = useState(true)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [liveFailed, setLiveFailed] = useState(false)

  useEffect(() => {
    setIsDark(detectIsDarkTheme())
    setReducedMotion(detectReducedMotion())
    const observer = new MutationObserver(() => setIsDark(detectIsDarkTheme()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const onMq = () => setReducedMotion(Boolean(mq?.matches))
    mq?.addEventListener?.('change', onMq)
    return () => {
      observer.disconnect()
      mq?.removeEventListener?.('change', onMq)
    }
  }, [])

  const resolved = useMemo(() => resolveBotAvatar(avatar, seed), [avatar, seed])
  const effectiveState = stateOverride ?? getRestingAvatarState(!disabled, resolved.state)
  const definition = useMemo(
    () => toAvatarDefinition(resolved.shape, resolved.customDef),
    [resolved.shape, resolved.customDef],
  )
  const eyeColor = getAvatarEyeColor(resolved.material, isDark)
  const useLive = mode === 'live' && !reducedMotion && !liveFailed

  useEffect(() => {
    if (!useLive) {
      mountedRef.current?.destroy()
      mountedRef.current = null
      return
    }
    const el = hostRef.current
    if (!el) return
    const opts = {
      definition,
      color: resolved.color,
      eyeColor,
      material: resolveMaterial(resolved.material),
      depth: 7,
      state: effectiveState,
      mood: resolved.mood,
      followPointer,
      reducedMotion: 'system' as const,
      label: seed?.name ?? definition.name,
    }
    try {
      if (mountedRef.current) {
        mountedRef.current.update(opts)
      } else {
        mountedRef.current = mountAvatar(el, opts)
      }
    } catch {
      mountedRef.current?.destroy()
      mountedRef.current = null
      setLiveFailed(true)
    }
  }, [useLive, definition, resolved.color, resolved.material, resolved.mood, eyeColor, effectiveState, followPointer, seed?.name])

  useEffect(() => () => {
    mountedRef.current?.destroy()
    mountedRef.current = null
  }, [])

  const staticSvg = useMemo(
    () => (useLive ? '' : renderBotStaticSvg(avatar, seed, isDark, size, effectiveState)),
    [useLive, avatar, seed, isDark, size, effectiveState],
  )

  return (
    <div
      ref={useLive ? hostRef : undefined}
      aria-hidden="true"
      className={cn(className)}
      style={{
        width: size,
        height: size,
        display: 'inline-grid',
        placeItems: 'center',
        background: 'transparent',
        border: 0,
        flexShrink: 0,
        opacity: disabled ? 0.52 : 1,
      }}
      {...(!useLive && staticSvg ? { dangerouslySetInnerHTML: { __html: staticSvg } } : {})}
    />
  )
}
