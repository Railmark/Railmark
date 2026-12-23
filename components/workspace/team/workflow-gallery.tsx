'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ArrowRight, Bot, GitFork, Plus, UserCheck } from 'lucide-react'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ErrorLine } from '@/components/ui/form-parts'
import { TeamPageHeader } from './team-page-header'
import { WorkflowThumbnail } from './workflow-thumbnail'

export function WorkflowGallery({ workflows, isAdmin, busy, error, onOpen, onCreate }: {
  workflows: TeamWorkflow[]
  isAdmin: boolean
  busy: boolean
  error: string
  onOpen: (id: number) => void
  onCreate: () => void
}) {
  return (
    <section aria-label={t('编排流工作台')} className="@container rm-enter flex flex-col gap-4">
      <TeamPageHeader
        headingId="team-workflow-title"
        title={t('编排流')}
        meta={<>{workflows.length} {t('条流')}</>}
        actions={isAdmin ? (
          <Button type="button" size="sm" disabled={busy} onClick={onCreate}>
            <Plus aria-hidden="true" />{t('新建流')}
          </Button>
        ) : undefined}
      />
      <ErrorLine message={error} />
      <ul aria-label={t('编排流列表')} className="grid grid-cols-1 content-start gap-3.5 @min-[40rem]:grid-cols-2 @min-[64rem]:grid-cols-3">
        {workflows.map(workflow => {
          const bots = workflow.nodes.filter(n => n.data.kind === 'bot').length
          const reviews = workflow.nodes.filter(n => n.data.kind === 'review').length
          return (
            <li key={workflow.id} className="min-w-0">
              <Card variant="default" className="h-full min-w-0 gap-0 overflow-hidden border border-border p-0 shadow-[var(--surface-shadow)] transition-colors hover:border-foreground/20">
                <button
                  type="button"
                  id={'workflow-card-' + workflow.id}
                  aria-label={t('打开编排流 {0}', workflow.name)}
                  className="flex h-full w-full min-w-0 flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  onClick={() => onOpen(workflow.id)}
                >
                  <WorkflowThumbnail workflow={workflow} />
                  <span className="flex min-w-0 flex-1 flex-col gap-2 p-3.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <GitFork aria-hidden="true" className="size-4 shrink-0 text-muted" />
                      <span className="min-w-0 truncate text-sm font-semibold">{workflow.name}</span>
                    </span>
                    {workflow.description && <span className="line-clamp-2 text-xs text-muted">{workflow.description}</span>}
                    <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs tabular-nums text-muted">
                      <span>{workflow.nodes.length} {t('节点')}</span>
                      <span className="inline-flex items-center gap-1"><Bot aria-hidden="true" className="size-3" />{bots} Bot</span>
                      <span className="inline-flex items-center gap-1"><UserCheck aria-hidden="true" className="size-3" />{reviews} {t('审阅')}</span>
                      <span className="ms-auto flex items-center gap-1.5">
                        {!workflow.enabled && <Chip size="sm" variant="soft"><Chip.Label>{t('已停用')}</Chip.Label></Chip>}
                        {workflow.isDefault && <Chip size="sm" variant="soft" color="accent"><Chip.Label>{t('默认')}</Chip.Label></Chip>}
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </span>
                    </span>
                  </span>
                </button>
              </Card>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
