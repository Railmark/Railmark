'use client'

import { Avatar } from '@heroui/react/avatar'
import claudeColorSvg from '@lobehub/icons-static-svg/icons/claude-color.svg'
import cursorSvg from '@lobehub/icons-static-svg/icons/cursor.svg'
import geminicliColorSvg from '@lobehub/icons-static-svg/icons/geminicli-color.svg'
import grokSvg from '@lobehub/icons-static-svg/icons/grok.svg'
import openaiSvg from '@lobehub/icons-static-svg/icons/openai.svg'
import opencodeSvg from '@lobehub/icons-static-svg/icons/opencode.svg'
import { Bot, Terminal } from 'lucide-react'
import type { BotEngine } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'

type StaticAsset = string | { src: string }

function resolveAssetSrc(asset: StaticAsset): string {
  return typeof asset === 'string' ? asset : asset.src
}

const COLOR_ENGINE_ASSETS: Partial<Record<BotEngine, StaticAsset>> = {
  claude: claudeColorSvg,
  gemini: geminicliColorSvg,
}

const MASK_ENGINE_ASSETS: Partial<Record<BotEngine, StaticAsset>> = {
  grok: grokSvg,
  codex: openaiSvg,
  opencode: opencodeSvg,
  cursor: cursorSvg,
}

export function BotEngineIcon({ engine, className }: {
  engine?: BotEngine
  className?: string
}) {
  const colorAsset = engine ? COLOR_ENGINE_ASSETS[engine] : undefined
  if (colorAsset) {
    return (
      <img
        src={resolveAssetSrc(colorAsset)}
        alt=""
        aria-hidden="true"
        className={cn('inline-block shrink-0 object-contain', className)}
      />
    )
  }

  const maskAsset = engine ? MASK_ENGINE_ASSETS[engine] : undefined
  if (maskAsset) {
    const src = resolveAssetSrc(maskAsset)
    return (
      <span
        aria-hidden="true"
        className={cn('inline-block shrink-0 bg-current', className)}
        style={{
          maskImage: `url(${src})`,
          WebkitMaskImage: `url(${src})`,
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          maskPosition: 'center',
          WebkitMaskPosition: 'center',
          maskSize: 'contain',
          WebkitMaskSize: 'contain',
        }}
      />
    )
  }

  if (engine === 'custom') {
    return <Terminal aria-hidden="true" className={cn('shrink-0', className)} />
  }

  return <Bot aria-hidden="true" className={cn('shrink-0', className)} />
}

export function BotEngineAvatar({ engine, size = 'sm', className }: {
  engine?: BotEngine
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  return (
    <Avatar size={size} variant="soft" color="default" className={cn('shrink-0 border border-border/60', className)}>
      <Avatar.Fallback className="text-foreground">
        <BotEngineIcon engine={engine} className="size-4" />
      </Avatar.Fallback>
    </Avatar>
  )
}
