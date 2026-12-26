'use client'

import { Check, ChevronDown, Copy, Loader2, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useFocusRing } from 'react-aria'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { BotEngine, BotTriggerMode } from '@/lib/cloud/types'
import { BOT_ENGINE_META } from '@/lib/cloud/bot-templates'
import { t } from '@/lib/i18n'
import { ScrollArea } from '@/components/ui/scroll-area'
import { BotEngineIcon } from './bot-engine-avatar'
import styles from './team-bots-studio.module.scss'

export function BotEditorWell({
  mode = 'studio',
  compactPod = false,
  embedded = false,
  isAdmin,
  prompt,
  composedPrompt,
  botEngine,
  modelBadge,
  triggerMode,
  isUnready,
  engineCfgOpen,
  polishing = false,
  onChangePrompt,
  onRunAiPolish,
  onOpenEngineCfg,
  onChangeTriggerMode,
}: {
  mode?: 'studio' | 'create'
  compactPod?: boolean
  embedded?: boolean
  isAdmin: boolean
  prompt: string
  composedPrompt?: string
  botEngine: BotEngine
  modelBadge: string
  triggerMode: BotTriggerMode
  isUnready?: boolean
  engineCfgOpen: boolean
  polishing?: boolean
  onChangePrompt: (value: string) => void
  onRunAiPolish?: () => void
  onOpenEngineCfg: (trigger: HTMLElement | null) => void
  onChangeTriggerMode: (mode: BotTriggerMode) => void
}) {
  const [composedMode, setComposedMode] = useState(false)
  const [copyResult, setCopyResult] = useState<'copied' | 'failed'>()
  const { focusProps, isFocusVisible } = useFocusRing()
  const isStudio = mode === 'studio'
  const shownText = isStudio && composedMode ? (composedPrompt ?? prompt) : prompt
  const engineMeta = BOT_ENGINE_META[botEngine]
  const copyLabel = copyResult === 'copied' ? t('已复制') : copyResult === 'failed' ? t('复制失败') : t('复制指令')

  async function handleCopy(): Promise<void> {
    if (!shownText) return
    try { await copyToClipboard(shownText); setCopyResult('copied') } catch { setCopyResult('failed') }
    window.setTimeout(() => setCopyResult(undefined), 1600)
  }

  return (
    <div className={styles.editorSurface} data-embedded={embedded ? 'true' : undefined}>
      <div className={styles.wellTabsBar}>
        {isStudio ? (
          <div className={styles.wellTabs} role="tablist" aria-label={t('规则视图切换')}>
            <button type="button" role="tab" aria-selected={!composedMode} className={styles.wellTab} onClick={() => setComposedMode(false)}>
              &gt;_ {t('规则编辑')}
            </button>
            <button type="button" role="tab" aria-selected={composedMode} className={styles.wellTab} onClick={() => setComposedMode(true)}>
              ✦ {t('生效合成预览')}
            </button>
          </div>
        ) : (
          <div className={styles.wellTabs}>
            <span className={styles.wellTab} aria-selected="true">&gt;_ {t('执行规则草案')}</span>
          </div>
        )}

        <div className={styles.wellTabRight}>
          <span className={styles.wordCount}>{t('{0} 字', shownText.length)}</span>
          {isStudio ? (
            <>
              {isAdmin && onRunAiPolish ? (
                <button type="button" disabled={polishing} aria-busy={polishing || undefined}
                  className={`${styles.aiPolishBtn} disabled:cursor-not-allowed disabled:opacity-65`} onClick={onRunAiPolish}>
                  {polishing
                    ? <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    : <Sparkles className="size-3" aria-hidden="true" />}
                  <span>{polishing ? t('润色中…') : t('AI 润色规则')}</span>
                </button>
              ) : null}
              <button type="button" className={styles.copyIconBtn} disabled={!shownText}
                aria-label={copyLabel} title={copyLabel} onClick={() => void handleCopy()}>
                {copyResult === 'copied'
                  ? <Check className="size-3.5" style={{ color: 'var(--success)' }} aria-hidden="true" />
                  : <Copy className="size-3.5" aria-hidden="true" />}
              </button>
              <span className="sr-only" aria-live="polite">
                {copyResult === 'copied' ? t('已复制') : copyResult === 'failed' ? t('复制失败') : ''}
              </span>
            </>
          ) : null}
        </div>
      </div>

      {isStudio && composedMode ? (
        <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
          <pre className={styles.composedView} aria-label={t('生效合成预览指令')}>{composedPrompt}</pre>
        </ScrollArea>
      ) : (
        <textarea
          {...focusProps}
          data-focus-visible={isFocusVisible || undefined}
          aria-label={isStudio ? t('Bot 执行规则 Prompt') : t('新建 Bot 执行规则草案')}
          className={styles.promptTextarea}
          readOnly={!isAdmin}
          spellCheck={false}
          placeholder={t('描述该 Bot 的职责边界、输入输出格式与硬性红线，例如：只读审查 SQL 索引与并发风险，输出文件路径与行号证据…')}
          value={prompt}
          onChange={e => onChangePrompt(e.target.value)}
        />
      )}

      <div className={styles.f2RuntimePod} role="group" aria-label={t('执行器与唤醒配置')} data-compact={compactPod ? 'true' : undefined}>
        <div className={styles.runtimeGroup}>
          {!compactPod && <span className={styles.runtimeLabel}>{t('执行器')}</span>}
          <button
            type="button"
            disabled={!isAdmin}
            className={styles.engineTriggerBtn}
            title={`${engineMeta.label} · ${modelBadge}`}
            data-active={engineCfgOpen ? 'true' : undefined}
            data-tone={isUnready ? 'amber' : undefined}
            aria-label={t('配置执行器与模型')} aria-haspopup="dialog" aria-expanded={engineCfgOpen}
            onClick={e => onOpenEngineCfg(e.currentTarget)}
          >
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: isUnready ? 'var(--warning)' : 'var(--success)' }} />
            <BotEngineIcon engine={botEngine} className="size-3.5 shrink-0" />
            <span className="shrink-0">{engineMeta.label}</span>
            {!compactPod && <span className="min-w-0 truncate font-mono text-[11px] text-muted" title={modelBadge}>· {modelBadge}</span>}
            <ChevronDown className="size-3 shrink-0 text-muted" aria-hidden="true" />
          </button>
        </div>

        <div className={styles.runtimeGroup}>
          {!compactPod && <span className={styles.runtimeLabel}>{t('唤醒')}</span>}
          <div className={styles.triggerSeg} role="group" aria-label={t('触发方式')}>
            <button
              type="button"
              disabled={!isAdmin}
              aria-pressed={triggerMode === 'manual'}
              className={styles.triggerSegBtn}
              onClick={() => onChangeTriggerMode('manual')}
            >
              {t('手动确认')}
            </button>
            <button
              type="button"
              disabled={!isAdmin}
              aria-pressed={triggerMode === 'auto'}
              className={styles.triggerSegBtn}
              onClick={() => onChangeTriggerMode('auto')}
            >
              {t('自动唤醒')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
