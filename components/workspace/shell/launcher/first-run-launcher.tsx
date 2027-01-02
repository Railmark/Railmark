'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { useAutomationConfiguration } from '@/components/automation/automation-settings-state'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { syncLocalStarterEnginesFromTools } from '@/lib/cloud/starter-engine'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { RailmarkBrandMark } from './launcher-brand-icons'
import { fireCenterExplosion } from './launcher-explosion'
import { LauncherLogPopover } from './launcher-log-popover'
import { LauncherStepAI } from './launcher-step-ai'
import { LauncherStepExtensions } from './launcher-step-extensions'
import { EXTENSION_IDS, PRIMARY_IDS, markLauncherCompleted, useLauncherState } from './use-launcher-state'
import styles from './launcher.module.scss'

interface FirstRunLauncherProps {
  onFinish: () => void
  openerId?: string | null
}

type ExitMode = 'explode' | 'dismiss' | null

function isReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function FirstRunLauncher({ onFinish, openerId }: FirstRunLauncherProps) {
  const { detect, detectRunners } = useAutomationConfiguration()
  const state = useLauncherState(() => {
    void detect()
    void detectRunners()
  })
  const [exitMode, setExitMode] = useState<ExitMode>(null)
  const exitingRef = useRef(false)
  const finishedRef = useRef(false)
  const detonatedRef = useRef(false)
  const blastTimerRef = useRef<number | null>(null)
  const lastTriggerRef = useRef<HTMLElement | null>(null)
  const onFinishRef = useRef(onFinish)
  onFinishRef.current = onFinish

  useEffect(() => {
    lastTriggerRef.current = openerId
      ? document.getElementById(openerId)
      : document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      if (blastTimerRef.current !== null) window.clearTimeout(blastTimerRef.current)
      document.body.style.overflow = prevOverflow
      delete document.documentElement.dataset.launcherCover
      lastTriggerRef.current?.focus({ preventScroll: true })
    }
  }, [openerId])

  useEffect(() => {
    if (exitMode === null) document.documentElement.dataset.launcherCover = 'true'
  }, [exitMode])

  const detonate = useCallback(() => {
    if (detonatedRef.current) return
    detonatedRef.current = true
    delete document.documentElement.dataset.launcherCover
    fireCenterExplosion()
  }, [])

  const completeExit = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    delete document.documentElement.dataset.launcherCover
    onFinishRef.current()
  }, [])

  const beginExit = useCallback((mode: 'explode' | 'dismiss') => {
    markLauncherCompleted()
    if (isDesktopRuntime()) void syncLocalStarterEnginesFromTools(state.tools).catch(() => {})
    if (exitingRef.current) return
    exitingRef.current = true

    if (mode === 'dismiss' || isReducedMotion()) {
      delete document.documentElement.dataset.launcherCover
      setExitMode('dismiss')
      return
    }
    setExitMode('explode')
    blastTimerRef.current = window.setTimeout(() => {
      blastTimerRef.current = null
      detonate()
    }, 75)
  }, [detonate, state.tools])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || exitingRef.current) return
      event.preventDefault()
      if (state.logTarget) state.closeLog(true)
      else beginExit('dismiss')
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [state, beginExit])

  const isStep2 = state.step === 'extensions'
  const isApi = state.step === 'api'
  const readyPrimary = PRIMARY_IDS.some(id => state.tools[id]?.status === 'ready')
  const readyCaps = EXTENSION_IDS.filter(id => state.tools[id]?.status === 'ready').length
  const installingCaps = EXTENSION_IDS.filter(id => state.tools[id]?.status === 'installing' || state.tools[id]?.status === 'queued')
  const failedCaps = EXTENSION_IDS.filter(id => state.tools[id]?.status === 'failed')
  const selectedCaps = EXTENSION_IDS.filter(id => state.selectedCaps.has(id) && state.tools[id]?.installable && state.tools[id]?.status !== 'ready')

  const title = isStep2 ? t('按需选装扩展能力与集成') : isApi ? t('配置云端 API Key 直连') : t('检测本机 AI 引擎')
  const subtitle = isStep2
    ? t('支持单项安装或勾选批量安装，跳过后可随时在「设置 → 能力中心」管理。')
    : isApi
      ? t('在当前面板原位切换，跳过本机 CLI 安装也可使用需求助手。')
      : t('主力需求澄清与研发 CLI 可一键安装；另自动探测 5 款本地 Bot 编排引擎。')

  const footerLabel = !isStep2
    ? t('下一步：能力与集成 →')
    : installingCaps.length > 0
      ? t('正在安装 ({0}/{1})…', 1, installingCaps.length)
      : failedCaps.length > 0
        ? t('重试失败项 ({0})', failedCaps.length)
        : readyCaps > 0 && selectedCaps.length === 0
          ? t('进入工作台 →')
          : selectedCaps.length > 0
            ? t('一键安装并进入 ({0})', selectedCaps.length)
            : t('直接进入工作台')

  function onPrimaryClick() {
    if (exitingRef.current) return
    if (!isStep2) {
      state.closeLog(false)
      state.setStep('extensions')
      return
    }
    if (failedCaps.length > 0) {
      void state.runBatch(failedCaps)
      return
    }
    if (selectedCaps.length > 0) {
      void state.runBatch(selectedCaps).then(ok => {
        if (ok) beginExit('explode')
      })
      return
    }
    beginExit('explode')
  }

  const exploding = exitMode === 'explode'
  const dismissing = exitMode === 'dismiss'

  return (
    <div id="first-run-launcher" role="dialog" aria-modal="true" aria-labelledby="launcher-title"
      data-exit-mode={exitMode ?? undefined} className={styles.overlay}>
      <motion.div
        className={styles.surfaceLayer}
        initial={{ opacity: 0 }}
        animate={exploding ? { opacity: [1, 1, 0] } : dismissing ? { opacity: 0 } : { opacity: 1 }}
        transition={exploding ? { duration: 0.34, times: [0, 0.22, 1], ease: [0.16, 1, 0.3, 1] }
          : dismissing ? { duration: isReducedMotion() ? 0.12 : 0.14, ease: 'easeOut' }
            : { duration: isReducedMotion() ? 0.12 : 0.16, ease: [0.23, 1, 0.32, 1] }}
        onAnimationComplete={() => {
          if (dismissing) completeExit()
        }}
      >
        <header className={styles.topbar}>
          <div className="w-[140px] shrink-0" aria-hidden="true" />
          <div className={styles.brandInline}><RailmarkBrandMark size={17} /><span>Railmark</span></div>
          <span className={styles.stepMeta}>{isStep2 ? t('首次启动 · 2 / 2') : t('首次启动 · 1 / 2')}</span>
        </header>

        <main className={styles.body}>
          <motion.div
            id="launcher-envelope"
            className={styles.envelope}
            initial={false}
            animate={exploding ? { scale: [1, 0.9, 1.32], opacity: [1, 1, 0], filter: ['blur(0px)', 'blur(0px)', 'blur(8px)'] } : { scale: 1, opacity: 1, filter: 'blur(0px)' }}
            transition={exploding ? { duration: 0.38, times: [0, 0.2, 1], ease: [0.16, 1, 0.3, 1] } : { duration: 0 }}
            onAnimationComplete={() => {
              if (exploding) {
                detonate()
                completeExit()
              }
            }}
          >
            <div className={styles.intro}>
              <div className={styles.introCopy}>
                <h1 id="launcher-title">{title}</h1>
                <p>{subtitle}</p>
              </div>
              <nav className={styles.stepper} aria-label={t('启动设置步骤')}>
                <button type="button" id="step-pill-1" aria-current={!isStep2 ? 'step' : undefined}
                  className={cn(styles.stepPill, isStep2 && styles.stepDone)} onClick={() => { state.closeLog(false); state.setStep('ai') }}>
                  <span className={styles.stepNum}>{isStep2 ? '✓' : '01'}</span><span>{t('AI 引擎')}</span>
                </button>
                <button type="button" id="step-pill-2" aria-current={isStep2 ? 'step' : undefined}
                  className={styles.stepPill} onClick={() => { state.closeLog(false); state.setStep('extensions') }}>
                  <span className={styles.stepNum}>02</span><span>{t('能力与集成')}</span>
                </button>
              </nav>
            </div>

            <div className={styles.stage} id="launcher-stage">
              {isStep2 ? (
                <LauncherStepExtensions
                  platform={state.platform} tools={state.tools} selectedCaps={state.selectedCaps} logTarget={state.logTarget}
                  onToggleCap={state.toggleCap} onInstall={id => void state.installSingle(id)} onCancel={state.cancelInstall}
                  onOpenLog={state.openLog} onOpenExternal={target => void state.openExternal(target)}
                />
              ) : (
                <LauncherStepAI
                  mode={isApi ? 'api' : 'ai'} scanning={state.scanning} tools={state.tools} logTarget={state.logTarget}
                  onSwitchMode={mode => { state.closeLog(false); state.setStep(mode) }} onRecheck={() => void state.recheck()}
                  onInstall={id => void state.installSingle(id)} onCancel={state.cancelInstall}
                  onOpenExternal={target => void state.openExternal(target)} onOpenLog={state.openLog}
                />
              )}
              <LauncherLogPopover toolId={state.logTarget} tool={state.logTarget ? state.tools[state.logTarget] : undefined} onClose={state.closeLog} />
            </div>

            <div className={styles.footer}>
              <div className={styles.footerLeft}>
                {isStep2 ? (
                  <>
                    <Button type="button" variant="ghost" size="xs" onClick={() => { state.closeLog(false); state.setStep('ai') }}>{t('← 上一步')}</Button>
                    <Button type="button" variant="ghost" size="xs" onClick={() => beginExit('explode')}>{t('跳过，直接进入')}</Button>
                  </>
                ) : isApi ? (
                  <Button type="button" variant="ghost" size="xs" onClick={() => state.setStep('ai')}>{t('← 返回本机 CLI 检测')}</Button>
                ) : (
                  <Button type="button" variant="ghost" size="xs" onClick={() => beginExit('explode')}>{t('暂不配置，先浏览工作台')}</Button>
                )}
              </div>
              <div className={styles.footerRight}>
                <Button type="button" id="launcher-primary-cta" variant={!isStep2 && !readyPrimary ? 'outline' : 'default'}
                  size="sm" disabled={isStep2 && installingCaps.length > 0} className={styles.footerPrimaryBtn}
                  onClick={onPrimaryClick}>
                  {footerLabel}
                </Button>
              </div>
            </div>
          </motion.div>
        </main>
      </motion.div>

      {exploding && (
        <div className={styles.blastField} aria-hidden="true">
          <motion.div className={styles.blastCore}
            initial={{ x: '-50%', y: '-50%', scale: 0.25, opacity: 0 }}
            animate={{ x: '-50%', y: '-50%', scale: [0.25, 1.15, 2.1], opacity: [0, 0.95, 0] }}
            transition={{ duration: 0.36, times: [0, 0.24, 1], ease: [0.16, 1, 0.3, 1] }} />
          <motion.div className={styles.blastRingPrimary}
            initial={{ x: '-50%', y: '-50%', scale: 0.06, opacity: 0 }}
            animate={{ x: '-50%', y: '-50%', scale: [0.06, 0.06, 2.4], opacity: [0, 0.92, 0] }}
            transition={{ duration: 0.38, times: [0, 0.2, 1], ease: [0.16, 1, 0.3, 1] }} />
          <motion.div className={styles.blastRingSecondary}
            initial={{ x: '-50%', y: '-50%', scale: 0.06, opacity: 0 }}
            animate={{ x: '-50%', y: '-50%', scale: [0.06, 0.06, 2.0], opacity: [0, 0.65, 0] }}
            transition={{ duration: 0.38, delay: 0.04, times: [0, 0.2, 1], ease: [0.16, 1, 0.3, 1] }} />
        </div>
      )}
    </div>
  )
}
