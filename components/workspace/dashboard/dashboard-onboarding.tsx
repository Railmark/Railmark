'use client'

import { ArrowRight, Check, FolderGit2, Layers, MessageSquare, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { useAutomationConfiguration } from '@/components/automation/automation-settings-state'
import { Button } from '@/components/ui/button'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollabList } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import { useColdStartStore } from '@/lib/onboarding/cold-start-store'
import type { TeamView } from '@/lib/types'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import styles from './dashboard-onboarding.module.scss'

interface DashboardOnboardingProps {
  projectCount: number
  requirementCount: number
  onPickProject: () => void
  onCreateRequirement?: () => void
  onTeamSection?: (section: TeamView) => void
  onOpenCollab?: () => void
}

export function DashboardOnboarding({
  projectCount,
  requirementCount,
  onPickProject,
  onCreateRequirement,
  onTeamSection,
  onOpenCollab,
}: DashboardOnboardingProps) {
  const dismiss = useColdStartStore(s => s.dismiss)
  const loadDemo = useColdStartStore(s => s.loadDemo)
  const { runners, capabilities, detecting, providerLabel } = useAutomationConfiguration()
  const actors = useTeamStore(s => s.actors)
  const activeTeamId = useTeamStore(s => s.activeTeamId)
  const sessions = useCollabList()

  const detectedCount = useMemo(() => {
    const ids = new Set<string>()
    for (const r of runners) {
      if (r.available) ids.add(r.id)
    }
    for (const p of capabilities?.providers ?? []) {
      if (p.available) ids.add(p.id)
    }
    return ids.size
  }, [runners, capabilities])

  const enabledBots = useMemo(
    () => actors.filter(a => a.teamId === activeTeamId && a.kind === 'bot' && a.enabled).length,
    [actors, activeTeamId],
  )

  const step1Done = projectCount > 0
  const step2Done = requirementCount > 0
  const step3Done = sessions.length > 0

  const statusText = detecting
    ? t('正在检测本机 AI 工具')
    : detectedCount > 0
      ? t('已检测到 {0} 个本机工具，已启用 {1} 个 AI 助手', detectedCount, enabledBots)
      : t('暂未检测到本机命令行工具，可先载入示例体验或在团队与 AI 中配置')

  const modules = [
    {
      id: 'versions',
      role: 'planner' as const,
      botId: 101,
      title: t('需求与版本'),
      description: t('先拆解清楚范围与日期，再决定什么时候进入执行。'),
    },
    {
      id: 'team',
      role: 'coder' as const,
      botId: 102,
      title: t('团队与 AI 助手'),
      description: t('统一管理本机引擎、助手分工与自动化流程。'),
    },
    {
      id: 'delivery',
      role: 'verifier' as const,
      botId: 103,
      title: t('代码改动与验收'),
      description: t('每一步都有摘要和文件路径，方便随时复核或回退。'),
    },
  ]

  return (
    <div className={styles.wrap} data-dashboard-onboarding="true">
      <div className={styles.container}>
        <div className={styles.statusBar} role="status" aria-live="polite">
          <div className={styles.statusLead}>
            <span className={styles.statusDot} data-ready={detectedCount > 0 || undefined} aria-hidden="true" />
            <span className={styles.statusTitle}>
              {detectedCount > 0 ? t('系统已自动就绪') : t('助手引擎待配置')}
            </span>
            <span className={styles.statusDetail}>
              {statusText}
              {detectedCount > 0 && providerLabel ? ` · ${t('默认使用 {0}', providerLabel)}` : ''}
            </span>
          </div>
          {onTeamSection && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className={styles.quietBtn}
              onClick={() => onTeamSection('team-bots')}
            >
              {t('更换引擎')}
            </Button>
          )}
        </div>

        <div className={styles.tray}>
          <div className={styles.card}>
            <header className={styles.header}>
              <div className={styles.headingGroup}>
                <h2>{t('90 秒跑通首单')}</h2>
                <p>{t('从导入仓库到查看协作结果，只需三步；没有本地仓库时也可以先体验示例项目。')}</p>
              </div>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className={styles.dismissBtn}
                onClick={dismiss}
              >
                {t('暂不引导')}
              </Button>
            </header>

            <ol className={styles.steps}>
              <li className={styles.step} data-done={step1Done || undefined}>
                <span className={styles.stepMarker} aria-hidden="true">
                  {step1Done ? <Check size={13} strokeWidth={2.5} /> : '1'}
                </span>
                <div className={styles.stepBody}>
                  <div className={styles.stepTitleRow}>
                    <strong>{t('导入本地 Git 仓库')}</strong>
                    {step1Done && <span className={styles.doneTag}>{t('已导入 {0} 个项目', projectCount)}</span>}
                  </div>
                  <p>{t('关联你的代码目录，后续改动会运行在独立分支中。')}</p>
                  <div className={styles.stepActions}>
                    <Button type="button" size="sm" onClick={onPickProject}>
                      <FolderGit2 size={14} aria-hidden="true" />
                      <span>{t('导入本地 Git 仓库')}</span>
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={loadDemo}>
                      <Sparkles size={14} aria-hidden="true" />
                      <span>{t('载入示例项目体验')}</span>
                    </Button>
                  </div>
                </div>
              </li>

              <li className={styles.step} data-done={step2Done || undefined}>
                <span className={styles.stepMarker} aria-hidden="true">
                  {step2Done ? <Check size={13} strokeWidth={2.5} /> : '2'}
                </span>
                <div className={styles.stepBody}>
                  <div className={styles.stepTitleRow}>
                    <strong>{t('写下第一条需求')}</strong>
                    {step2Done && <span className={styles.doneTag}>{t('已记录 {0} 条需求', requirementCount)}</span>}
                  </div>
                  <p>{t('用几句话说明要做的事，也可以先用需求池整理优先级。')}</p>
                </div>
                {onCreateRequirement && (
                  <Button type="button" size="xs" variant="outline" className={styles.stepTrailing} onClick={onCreateRequirement}>
                    <Layers size={13} aria-hidden="true" />
                    <span>{t('去写需求')}</span>
                  </Button>
                )}
              </li>

              <li className={styles.step} data-done={step3Done || undefined}>
                <span className={styles.stepMarker} aria-hidden="true">
                  {step3Done ? <Check size={13} strokeWidth={2.5} /> : '3'}
                </span>
                <div className={styles.stepBody}>
                  <div className={styles.stepTitleRow}>
                    <strong>{t('安排执行并在协作空间查看接力')}</strong>
                    {step3Done && <span className={styles.doneTag}>{t('已创建 {0} 条协作会话', sessions.length)}</span>}
                  </div>
                  <p>{t('为需求安排自动化流程后，可以在协作空间查看每一步的摘要与改动。')}</p>
                </div>
                {onOpenCollab && (
                  <Button type="button" size="xs" variant="ghost" className={styles.stepTrailing} onClick={onOpenCollab}>
                    <MessageSquare size={13} aria-hidden="true" />
                    <span>{step3Done ? t('查看协作记录') : t('前往协作空间')}</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </Button>
                )}
              </li>
            </ol>
          </div>
        </div>

        <section className={styles.modules} aria-label={t('团队与 AI')}>
          {modules.map(item => (
            <div key={item.id} className={styles.moduleItem}>
              <BotCharacterAvatar
                seed={{ id: item.botId, role: item.role, name: item.title }}
                size={34}
                mode="static"
                followPointer={false}
              />
              <div className={styles.moduleText}>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
