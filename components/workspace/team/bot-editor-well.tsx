'use client'

import { Check, ChevronDown, Copy, LayoutTemplate, Loader2, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { MarkdownView } from '@/components/ui/markdown-view'
import { ScrollArea } from '@/components/ui/scroll-area'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { BOT_ENGINE_META, type BotBlueprint } from '@/lib/cloud/bot-templates'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { BotEngine, BotTriggerMode } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { BotAiDraftPopover } from './bot-ai-draft-popover'
import { BotAiPolishPopover } from './bot-ai-polish-popover'
import { BotEngineIcon } from './bot-engine-avatar'
import { BotTemplatePopover } from './bot-template-popover'
import type { StudioPolishState } from './use-bot-studio-state'
import styles from './team-bots-studio.module.scss'

export interface MountedSkillSummary {
  id: string
  name: string
  summary?: string
}

export function BotEditorWell({
  mode = 'studio',
  isAdmin,
  prompt,
  composedPrompt,
  mountedSkills = [],
  botEngine,
  modelBadge,
  triggerMode,
  isUnready,
  engineCfgOpen,
  polishState = null,
  activeBlueprintId,
  aiGoal = '',
  aiBusy = false,
  canUndoAi = false,
  onChangePrompt,
  onRunAiPolish,
  onApplyPolish,
  onDismissPolish,
  onChangeAiGoal,
  onRunAiDraft,
  onUndoAiDraft,
  onApplyBlueprint,
  onAppendBlueprint,
  onOpenEngineCfg,
  onChangeTriggerMode,
}: {
  mode?: 'studio' | 'create'
  isAdmin: boolean
  prompt: string
  composedPrompt?: string
  mountedSkills?: MountedSkillSummary[]
  botEngine: BotEngine
  modelBadge: string
  triggerMode: BotTriggerMode
  isUnready?: boolean
  engineCfgOpen: boolean
  polishState?: StudioPolishState | null
  activeBlueprintId?: string
  aiGoal?: string
  aiBusy?: boolean
  canUndoAi?: boolean
  onChangePrompt: (value: string) => void
  onRunAiPolish?: () => void
  onApplyPolish?: () => void
  onDismissPolish?: () => void
  onChangeAiGoal?: (value: string) => void
  onRunAiDraft?: () => void
  onUndoAiDraft?: () => void
  onApplyBlueprint?: (bp: BotBlueprint) => void
  onAppendBlueprint?: (bp: BotBlueprint) => void
  onOpenEngineCfg: (trigger: HTMLElement | null) => void
  onChangeTriggerMode: (mode: BotTriggerMode) => void
}) {
  const [composedMode, setComposedMode] = useState(false)
  const [copyResult, setCopyResult] = useState<'copied' | 'failed'>()
  const [editorFocused, setEditorFocused] = useState(false)
  const [tplOpen, setTplOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const tplTriggerRef = useRef<HTMLButtonElement>(null)
  const aiTriggerRef = useRef<HTMLButtonElement>(null)
  const polishTriggerRef = useRef<HTMLButtonElement>(null)
  const isStudio = mode === 'studio'
  const polishing = Boolean(polishState?.loading)
  const shownText = composedMode ? (composedPrompt ?? prompt) : prompt
  const engineMeta = BOT_ENGINE_META[botEngine]
  const copyLabel = copyResult === 'copied' ? t('已复制') : copyResult === 'failed' ? t('复制失败') : t('复制指令')

  async function handleCopy(): Promise<void> {
    if (!shownText) return
    try { await copyToClipboard(shownText); setCopyResult('copied') } catch { setCopyResult('failed') }
    window.setTimeout(() => setCopyResult(undefined), 1600)
  }

  return (
    <div className={styles.editorSurface} data-editor-focused={editorFocused ? 'true' : undefined}>
      <div className={styles.wellTabsBar}>
        <div className={styles.viewSeg} role="tablist" aria-label={t('规则视图切换')}>
          <button type="button" role="tab" aria-selected={!composedMode} aria-label={t('规则编辑')}
            className={styles.viewSegBtn} onClick={() => setComposedMode(false)}>
            {t('编辑规则')}
          </button>
          <button type="button" role="tab" aria-selected={composedMode} aria-label={t('生效合成预览')}
            className={styles.viewSegBtn} onClick={() => setComposedMode(true)}>
            ✦ {t('合成预览')}
          </button>
        </div>

        <div className={styles.wellTabRight}>
          {!isStudio && isAdmin && onChangeAiGoal && onRunAiDraft && onUndoAiDraft ? (
            <button ref={aiTriggerRef} type="button" disabled={aiBusy} aria-haspopup="dialog" aria-expanded={aiOpen}
              data-active={aiOpen ? 'true' : undefined} className={styles.aiPolishBtn}
              onClick={() => { setTplOpen(false); setAiOpen(prev => !prev) }}>
              {aiBusy ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3" aria-hidden="true" />}
              <span>{aiBusy ? t('正在推演…') : t('AI 草拟')}</span>
              <ChevronDown className="size-3 opacity-70" aria-hidden="true" />
            </button>
          ) : null}
          {isStudio && isAdmin && onRunAiPolish ? (
            <Tip content={t('AI 润色规则')}><button ref={polishTriggerRef} type="button" aria-haspopup="dialog" aria-expanded={Boolean(polishState)}
              aria-busy={polishing || undefined} data-active={polishState ? 'true' : undefined}
              aria-label={polishing ? t('润色中…') : t('AI 润色规则')}
              className={styles.aiPolishBtn}
              onClick={() => { setTplOpen(false); if (polishState) onDismissPolish?.(); else onRunAiPolish() }}>
              {polishing ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3" aria-hidden="true" />}
              <span>{polishing ? t('润色中…') : t('AI 润色')}</span>
            </button></Tip>
          ) : null}
          {isAdmin && onApplyBlueprint ? (
            <button ref={tplTriggerRef} type="button" className={styles.wellActionBtn}
              aria-haspopup="dialog" aria-expanded={tplOpen} data-active={tplOpen ? 'true' : undefined}
              onClick={() => { setAiOpen(false); onDismissPolish?.(); setTplOpen(prev => !prev) }}>
              <LayoutTemplate className="size-3" aria-hidden="true" />
              <span>{t('快速模板')}</span>
              <ChevronDown className="size-3 text-muted" aria-hidden="true" />
            </button>
          ) : null}
          <Tip content={copyLabel}><button type="button" className={styles.copyIconBtn} disabled={!shownText}
            aria-label={copyLabel} onClick={() => void handleCopy()}>
            {copyResult === 'copied'
              ? <Check className="size-3.5" style={{ color: 'var(--success)' }} aria-hidden="true" />
              : <Copy className="size-3.5" aria-hidden="true" />}
          </button></Tip>
          <span className="sr-only" aria-live="polite">
            {copyResult === 'copied' ? t('已复制') : copyResult === 'failed' ? t('复制失败') : ''}
          </span>
        </div>
      </div>

      {composedMode ? (
        <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
          <div className={styles.composedWrap} aria-label={t('生效合成预览指令')}>
            <MarkdownView content={prompt.trim() || t('暂未填写执行规则')} compact />
            <div className={styles.composedAppendix}>
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-muted">
                <Sparkles className="size-3 text-accent" aria-hidden="true" />
                <span>{t('运行时尾部自动注入 Skills ({0})', mountedSkills.length)}</span>
              </div>
              {mountedSkills.length ? (
                <ul className="mt-1.5 space-y-1 text-[11.5px] text-muted">
                  {mountedSkills.map(sk => (
                    <li key={sk.id} className="truncate">
                      • <strong className="font-medium text-foreground">[{sk.name}]</strong>{sk.summary ? ` ${sk.summary}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[11.5px] text-muted">{t('未挂载额外 Skill，直接按上述执行规则运行')}</p>
              )}
            </div>
          </div>
        </ScrollArea>
      ) : (
        <textarea
          className={styles.promptTextarea}
          aria-label={isStudio ? t('Bot 执行规则 Prompt') : t('新建 Bot 执行规则草案')}
          placeholder={t('描述该 Bot 的职责边界、输入输出格式与硬性红线，例如：只读审查 SQL 索引与并发风险，输出文件路径与行号证据…')}
          value={prompt}
          readOnly={!isAdmin}
          spellCheck={false}
          onFocus={() => setEditorFocused(true)}
          onBlur={() => setEditorFocused(false)}
          onChange={e => onChangePrompt(e.currentTarget.value)}
        />
      )}

      <div className={styles.f2RuntimePod} role="group" aria-label={t('执行器与唤醒配置')}>
        <div className={styles.runtimeGroup}>
          <Tip content={`${engineMeta.label} · ${modelBadge}`}><button
            type="button" disabled={!isAdmin} className={styles.engineTriggerBtn}
            data-active={engineCfgOpen ? 'true' : undefined} data-tone={isUnready ? 'amber' : undefined}
            aria-label={t('配置执行器与模型')} aria-haspopup="dialog" aria-expanded={engineCfgOpen}
            onClick={e => onOpenEngineCfg(e.currentTarget)}
          >
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: isUnready ? 'var(--warning)' : 'var(--success)' }} />
            <BotEngineIcon engine={botEngine} className="size-3.5 shrink-0" />
            <span className="shrink-0">{engineMeta.label}</span>
            <OverflowTip className="min-w-0 truncate font-mono text-[11px] text-muted" text={modelBadge}>· {modelBadge}</OverflowTip>
            <ChevronDown className="size-3 shrink-0 text-muted" aria-hidden="true" />
          </button></Tip>
        </div>

        <div className={styles.runtimeGroup}>
          <span className={styles.wordCount}>{t('{0} 字', shownText.length)}</span>
          <div className={styles.triggerSeg} role="group" aria-label={t('触发方式')}>
            <button type="button" disabled={!isAdmin} aria-pressed={triggerMode === 'manual'}
              className={styles.triggerSegBtn} onClick={() => onChangeTriggerMode('manual')}>
              {t('手动确认')}
            </button>
            <button type="button" disabled={!isAdmin} aria-pressed={triggerMode === 'auto'}
              className={styles.triggerSegBtn} onClick={() => onChangeTriggerMode('auto')}>
              {t('自动唤醒')}
            </button>
          </div>
        </div>
      </div>

      {isAdmin && onApplyBlueprint ? (
        <BotTemplatePopover
          open={tplOpen} anchor={tplTriggerRef} mode={mode} activeBlueprintId={activeBlueprintId}
          onApply={onApplyBlueprint} onAppend={onAppendBlueprint} onClose={() => setTplOpen(false)}
        />
      ) : null}
      {!isStudio && isAdmin && onChangeAiGoal && onRunAiDraft && onUndoAiDraft ? (
        <BotAiDraftPopover
          open={aiOpen} anchor={aiTriggerRef} aiGoal={aiGoal} aiBusy={aiBusy} canUndoAi={canUndoAi}
          onChangeAiGoal={onChangeAiGoal} onRunAiDraft={onRunAiDraft} onUndoAiDraft={onUndoAiDraft}
          onClose={() => setAiOpen(false)}
        />
      ) : null}
      {isStudio && isAdmin && onApplyPolish && onDismissPolish ? (
        <BotAiPolishPopover
          open={Boolean(polishState)} anchor={polishTriggerRef} polishState={polishState}
          onApply={onApplyPolish} onDismiss={onDismissPolish}
        />
      ) : null}
    </div>
  )
}
