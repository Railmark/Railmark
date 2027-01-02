'use client'

import { Button } from '@heroui/react/button'
import { Tip } from '@/components/ui/tip'
import { Code2, X } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { t } from '@/lib/i18n'
import type { BotAvatarConfig, BotAvatarState } from '@/lib/cloud/types'
import {
  BOT_AVATAR_MATERIALS,
  BOT_AVATAR_PALETTE,
  BOT_AVATAR_SHAPES,
  BOT_AVATAR_STATES,
  resolveBotAvatar,
  toAvatarDefinition,
  validateCustomAvatarJson,
  type BotAvatarSeed,
} from './bot-avatar-presets'
import { BotAnchoredPopover } from './bot-anchored-popover'
import { BotCharacterAvatar } from './bot-character-avatar'
import styles from './team-bots-popovers.module.scss'

interface AvatarEditorProps {
  botName: string
  avatar?: BotAvatarConfig
  seed?: BotAvatarSeed
  onChange: (next: BotAvatarConfig) => void
  onClose: () => void
}

export function BotAvatarPopover({ open, anchor, ...props }: AvatarEditorProps & {
  open: boolean
  anchor: RefObject<HTMLElement | null>
}) {
  return (
    <BotAnchoredPopover open={open} anchor={anchor} onClose={props.onClose}
      label={t('定制 {0} 形象', props.botName)} className={styles.avatarPopover}>
      <AvatarEditor {...props} />
    </BotAnchoredPopover>
  )
}

function AvatarEditor({ botName, avatar, seed, onChange, onClose }: AvatarEditorProps) {
  const [initialAvatar] = useState(() => resolveBotAvatar(avatar, seed))
  const [resolved, setAvatar] = useState(initialAvatar)
  const [previewState, setPreviewState] = useState<BotAvatarState>(resolved.state)
  const [jsonOpen, setJsonOpen] = useState(Boolean(resolved.customDef))
  const [jsonDraft, setJsonDraft] = useState(() => JSON.stringify(toAvatarDefinition(resolved.shape, resolved.customDef), null, 2))
  const [jsonError, setJsonError] = useState('')

  function handleJsonInput(raw: string): void {
    setJsonDraft(raw)
    const check = validateCustomAvatarJson(raw)
    if (check.ok) {
      setJsonError('')
      setAvatar(current => ({ ...current, customDef: check.value }))
    } else {
      setJsonError(check.errors[0] ?? t('JSON 校验失败'))
    }
  }

  return (
    <div className={styles.avatarLayout}>
      <div className={styles.avatarStageBox}>
        <div className={styles.previewHead}>
          <span>{t('3D 实时预览')}</span>
          <span>{BOT_AVATAR_MATERIALS.find(material => material.id === resolved.material)?.label}</span>
        </div>
        <div className={styles.avatarPreview}>
          <BotCharacterAvatar
            avatar={resolved}
            seed={seed}
            mode="live"
            stateOverride={previewState}
            size={104}
            followPointer
          />
        </div>

        <div className="flex flex-wrap justify-center gap-1" role="group" aria-label={t('预览动作状态')}>
          {BOT_AVATAR_STATES.map(st => (
            <button
              key={st.id}
              type="button"
              aria-pressed={previewState === st.id}
              className="rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                background: previewState === st.id ? 'var(--accent-soft)' : 'var(--bot-card)',
                color: previewState === st.id ? 'var(--accent-soft-foreground)' : 'var(--muted)',
              }}
              onClick={() => setPreviewState(st.id)}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-center gap-1" role="group" aria-label={t('神态切换')}>
          {(['neutral', 'happy'] as const).map(mood => (
            <button
              key={mood}
              type="button"
              aria-pressed={resolved.mood === mood}
              className="rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                background: resolved.mood === mood ? 'var(--accent-soft)' : 'var(--bot-card)',
                color: resolved.mood === mood ? 'var(--accent-soft-foreground)' : 'var(--muted)',
              }}
              onClick={() => setAvatar({ ...resolved, mood })}
            >
              {mood === 'neutral' ? t('冷静') : t('愉悦')}
            </button>
          ))}
        </div>
      </div>

      <div className={`${styles.avatarControls} flex min-w-0 flex-col gap-3`}>
        <div className={styles.popoverHead}>
          <span className="truncate text-[13px] font-semibold">{t('定制形象 · {0}', botName)}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t('自定义 Avatar JSON')}
              aria-pressed={jsonOpen}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors"
              style={{
                background: jsonOpen ? 'var(--accent-soft)' : 'var(--bot-card)',
                color: jsonOpen ? 'var(--accent-soft-foreground)' : 'var(--muted)',
              }}
              onClick={() => setJsonOpen(prev => !prev)}
            >
              <Code2 className="size-3" aria-hidden="true" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              aria-label={t('关闭形象定制')}
              className="inline-grid size-6 place-items-center rounded-full text-muted hover:text-foreground"
              onClick={onClose}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className={styles.cfgSectionLabel}>{t('角色轮廓')}</div>
          <div className={styles.shapeGrid} role="listbox" aria-label={t('选择角色轮廓')}>
            {BOT_AVATAR_SHAPES.map(shape => {
              const selected = !resolved.customDef && resolved.shape === shape.id
              return (
                <Tip key={shape.id} content={shape.label}><button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  aria-label={shape.label}
                  className={styles.shapeCell}
                  onClick={() => {
                    const next = { ...resolved, shape: shape.id }
                    delete next.customDef
                    setJsonDraft(JSON.stringify(shape.def, null, 2))
                    setJsonError('')
                    setAvatar(next)
                  }}
                >
                  <BotCharacterAvatar
                    avatar={{ ...resolved, shape: shape.id, customDef: undefined }}
                    seed={seed}
                    mode="static"
                    stateOverride="idle"
                    size={28}
                  />
                </button></Tip>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label={t('材质渲染')}>
            {BOT_AVATAR_MATERIALS.map(mat => (
              <button
                key={mat.id}
                type="button"
                aria-pressed={resolved.material === mat.id}
                className="rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors"
                style={{
                  background: resolved.material === mat.id ? 'var(--accent-soft)' : 'var(--bot-card)',
                  color: resolved.material === mat.id ? 'var(--accent-soft-foreground)' : 'var(--muted)',
                }}
                onClick={() => setAvatar({ ...resolved, material: mat.id })}
              >
                {mat.label}
              </button>
            ))}
          </div>
          <div className={styles.swatchRow} role="group" aria-label={t('主体配色')}>
            {BOT_AVATAR_PALETTE.map(hex => (
              <button
                key={hex}
                type="button"
                aria-label={hex}
                aria-pressed={resolved.color.toLowerCase() === hex.toLowerCase()}
                className={styles.swatch}
                style={{ background: hex }}
                onClick={() => setAvatar({ ...resolved, color: hex })}
              />
            ))}
          </div>
        </div>

        {jsonOpen ? (
          <div className={styles.jsonBox}>
            <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
              <span className="whitespace-nowrap font-medium">{t('自定义 Avatar JSON')}</span>
              <span className={styles.jsonStatus} role="status" data-ok={jsonError ? 'false' : 'true'}>
                {jsonError || t('✓ Schema 合法 (v1)')}
              </span>
            </div>
            <textarea
              aria-label={t('编辑自定义 Avatar JSON')}
              aria-invalid={Boolean(jsonError)}
              value={jsonDraft}
              onChange={e => handleJsonInput(e.target.value)}
              rows={4}
            />
          </div>
        ) : null}

        <div className={styles.popoverFoot}>
          <Button size="sm" variant="primary" isDisabled={Boolean(jsonError)} className="rounded-full px-4"
              onPress={() => { if (resolved !== initialAvatar) onChange(resolved); onClose() }}>
            {t('完成定制')}
          </Button>
        </div>
      </div>
    </div>
  )
}
