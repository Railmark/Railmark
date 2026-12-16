'use client'

import { Avatar } from '@heroui/react/avatar'
import { Bot, Terminal } from 'lucide-react'
import type { ComponentType } from 'react'
import type { BotEngine } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'
import {
  AntigravityGlyph,
  ClaudeGlyph,
  CursorGlyph,
  GeminiGlyph,
  GrokGlyph,
  OpenAIGlyph,
  OpenCodeGlyph,
} from './bot-engine-glyphs'

const ENGINE_GLYPHS: Partial<Record<BotEngine, ComponentType<{ className?: string }>>> = {
  codex: OpenAIGlyph,
  claude: ClaudeGlyph,
  grok: GrokGlyph,
  gemini: GeminiGlyph,
  opencode: OpenCodeGlyph,
  cursor: CursorGlyph,
  antigravity: AntigravityGlyph,
}

export function BotEngineIcon({ engine, className }: {
  engine?: BotEngine
  className?: string
}) {
  const Glyph = engine ? ENGINE_GLYPHS[engine] : undefined
  if (Glyph) {
    return <Glyph className={className} />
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
    <Avatar size={size} variant="soft" color="default" className={cn('shrink-0 border border-border bg-default/75', className)}>
      <Avatar.Fallback className="text-foreground">
        <BotEngineIcon engine={engine} className="size-4" />
      </Avatar.Fallback>
    </Avatar>
  )
}
