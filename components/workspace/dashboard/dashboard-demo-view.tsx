'use client'

import { ArrowRight, CheckCircle2, FileCode2, GitBranch, RotateCcw, Sparkles, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { useColdStartStore, type DemoStage } from '@/lib/onboarding/cold-start-store'
import { getDemoFixture } from '@/lib/onboarding/demo-fixture'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import styles from './dashboard-demo-view.module.scss'

interface DashboardDemoViewProps {
  onCreateRequirement?: () => void
}

export function DashboardDemoView({ onCreateRequirement }: DashboardDemoViewProps) {
  const demoStage = useColdStartStore(s => s.demoStage)
  const setDemoStage = useColdStartStore(s => s.setDemoStage)
  const clearDemo = useColdStartStore(s => s.clearDemo)
  const [relayFocused, setRelayFocused] = useState(false)
  const [scheduleHint, setScheduleHint] = useState(false)
  const relayRef = useRef<HTMLElement>(null)

  const fixture = useMemo(() => getDemoFixture(demoStage), [demoStage])
  const activeStage = fixture.stages[demoStage] ?? fixture.stages[1]!

  function focusRelay() {
    setRelayFocused(true)
    relayRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function advanceStage() {
    const next: DemoStage = demoStage === 0 ? 1 : demoStage === 1 ? 2 : 0
    setDemoStage(next)
  }

  return (
    <div className={styles.wrap} data-dashboard-demo="true">
      <div className={styles.container}>
        <div className={styles.demoStrip} role="region" aria-label={t('示例数据')}>
          <div className={styles.demoLead}>
            <span className={styles.demoPill}>
              <Sparkles size={12} aria-hidden="true" />
              <span>{t('示例数据')}</span>
            </span>
            <span className={styles.demoMeta}>
              <span className={styles.repoName}>{fixture.repoName}</span>
              <span>{t('仅存于本地内存，不会写入你的项目或仓库。')}</span>
            </span>
          </div>
          <Button type="button" size="xs" variant="outline" className={styles.clearBtn} onClick={clearDemo}>
            <X size={13} aria-hidden="true" />
            <span>{t('清空示例')}</span>
          </Button>
        </div>

        <div className={styles.tray}>
          <div className={styles.card}>
            <header className={styles.versionHeader}>
              <div className={styles.versionTitle}>
                <h2>{fixture.versionName}</h2>
                <span className={styles.branchTag}>
                  <GitBranch size={12} aria-hidden="true" />
                  <span>{fixture.branchName}</span>
                </span>
              </div>
              <div className={styles.metrics} role="status" aria-live="polite">
                <div className={styles.metric}>
                  <span className={styles.metricLabel}>{t('已完成')}</span>
                  <strong className={styles.metricValue}>{fixture.metrics.completed} / {fixture.metrics.total}</strong>
                </div>
                <div className={styles.metric}>
                  <span className={styles.metricLabel}>{t('进行中')}</span>
                  <strong className={styles.metricValue}>{fixture.metrics.inProgress}</strong>
                </div>
                <div className={styles.metric}>
                  <span className={styles.metricLabel}>{t('当前协作阶段')}</span>
                  <strong className={styles.metricValue}>{fixture.metrics.stageNumber} / {fixture.metrics.stageTotal}</strong>
                </div>
              </div>
            </header>

            <ul className={styles.reqList}>
              {fixture.requirements.map(req => (
                <li key={req.id} className={styles.reqRow}>
                  <div className={styles.reqMain}>
                    <span className={styles.reqKey}>{req.key}</span>
                    <span className={styles.reqTitle}>{req.title}</span>
                    <span className={styles.stateChip} data-state={req.state}>
                      {req.state === 'done' ? t('已完成') : req.state === 'in_progress' ? t('进行中') : t('待处理')}
                    </span>
                  </div>
                  {req.primaryAction === 'collab' ? (
                    <Button type="button" size="xs" variant="secondary" className={styles.rowAction} onClick={focusRelay}>
                      <span>{t('查看协作')}</span>
                      <ArrowRight size={12} aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className={styles.rowAction}
                      onClick={() => setScheduleHint(prev => !prev)}
                    >
                      <span>{t('安排执行')}</span>
                    </Button>
                  )}
                </li>
              ))}
            </ul>

            {scheduleHint && (
              <div className={styles.hintBar} role="status">
                <span>{t('示例需求暂不写入真实仓库，点击下方按钮可创建一条真实需求。')}</span>
                <div className={styles.hintActions}>
                  {onCreateRequirement && (
                    <Button type="button" size="xs" onClick={onCreateRequirement}>
                      {t('创建真实需求')}
                    </Button>
                  )}
                  <Button type="button" size="xs" variant="ghost" onClick={() => setScheduleHint(false)}>
                    {t('关闭提示')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>

        <section
          ref={relayRef}
          className={styles.relaySection}
          data-focused={relayFocused || undefined}
          aria-label={t('三段协作接力')}
        >
          <div className={styles.relayTop}>
            <h3>{t('三段协作接力')}</h3>
            <Button type="button" size="xs" variant="secondary" className={styles.advanceBtn} onClick={advanceStage}>
              {demoStage < 2 ? (
                <>
                  <span>{t('推进至下一阶段')}</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </>
              ) : (
                <>
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t('回到第 1 阶段')}</span>
                </>
              )}
            </Button>
          </div>

          <div className={styles.stageTabs} role="tablist" aria-label={t('三段协作接力')}>
            {fixture.stages.map(stage => {
              const selected = stage.index === demoStage
              const completed = stage.index < demoStage || (demoStage === 2 && stage.index === 2)
              return (
                <button
                  key={stage.index}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-selected={selected || undefined}
                  data-completed={completed || undefined}
                  className={styles.stageTab}
                  onClick={() => setDemoStage(stage.index)}
                >
                  <BotCharacterAvatar
                    seed={{ id: stage.botId, role: stage.botRole, name: stage.botName }}
                    size={28}
                    mode="static"
                    stateOverride={completed ? 'done' : selected ? 'working' : 'idle'}
                    followPointer={false}
                  />
                  <span className={styles.stageTabText}>
                    <span className={styles.stageIndex}>{t('步骤 {0}', stage.index + 1)}</span>
                    <strong className={styles.stageLabel}>{stage.title}</strong>
                  </span>
                </button>
              )
            })}
          </div>

          <div className={styles.relayBody} role="tabpanel">
            <div className={styles.stageSummaryHead}>
              <div className={styles.stageBotLead}>
                <BotCharacterAvatar
                  seed={{ id: activeStage.botId, role: activeStage.botRole, name: activeStage.botName }}
                  size={36}
                  mode="static"
                  stateOverride={demoStage === 2 ? 'done' : 'working'}
                  followPointer={false}
                />
                <div>
                  <div className={styles.stageNameLine}>
                    <strong>{activeStage.title}</strong>
                    <span className={styles.roleCaption}>{activeStage.roleLabel}</span>
                  </div>
                  <p className={styles.outputNote}>{activeStage.outputNote}</p>
                </div>
              </div>
              {demoStage === 2 && (
                <span className={styles.doneBanner}>
                  <CheckCircle2 size={13} aria-hidden="true" />
                  <span>{t('已推进到验收完成阶段，已完成计数已同步更新。')}</span>
                </span>
              )}
            </div>

            <p className={styles.summaryText}>{activeStage.summary}</p>

            <div className={styles.diffBlock}>
              <div className={styles.diffHeading}>{t('变更文件清单')}</div>
              <ul className={styles.diffList}>
                {activeStage.diffs.map(diff => (
                  <li key={diff.id} className={styles.diffRow}>
                    <div className={styles.diffPathLine}>
                      <FileCode2 size={13} className={styles.diffIcon} aria-hidden="true" />
                      <code className={styles.diffPath}>{diff.path}</code>
                    </div>
                    <div className={styles.diffSummaryLine}>
                      <span className={styles.diffSummary}>{diff.summary}</span>
                      <span className={styles.diffStats}>
                        <span className={styles.statAdd}>+{diff.additions}</span>
                        {diff.deletions > 0 && <span className={styles.statDel}>-{diff.deletions}</span>}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
