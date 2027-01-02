'use client'

import { Dropdown } from '@heroui/react/dropdown'
import { Header } from '@heroui/react/header'
import { ChevronDown, Layers, ListTree, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { renderScrollViewport } from '@/components/ui/scroll-area'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { priorityLabel, requirementStateLabel } from '@/lib/constants'
import { useCommentOnly } from '@/lib/discussion/permission'
import { t } from '@/lib/i18n'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import { useWorkspace } from '@/lib/workspace-store'
import { directionOf, directionTitle } from '../dashboard/dashboard-data'
import { Person } from '../dashboard/dashboard-parts'
import { ActorPicker } from '../shared/actor-picker'
import { DirectionDot } from '../shared/direction-badge'
import { DirectionPicker } from '../shared/direction-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityGlyph, PriorityPicker } from '../shared/priority-picker'
import { StateGlyph } from '../shared/status'
import { useAsyncAction } from '../shared/use-async-action'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import styles from './pool-island-row.module.scss'

function InlineScheduleCell({
  item,
  data,
  version,
  locked,
  onScheduled,
}: {
  item: Requirement
  data: Workspace
  version?: Version
  locked: boolean
  onScheduled: (message: string) => void
}) {
  const { busy, error, run, clearError } = useAsyncAction()
  const datePart = item.plannedDate ? item.plannedDate.slice(5).replace('-', '/') : ''
  const versionCode = version ? version.name.split(' ')[0] : ''
  const display = version
    ? (datePart ? `${versionCode} · ${datePart}` : versionCode)
    : t('未入版')
  const tipText = version ? `${t('入版排期')}：${version.name}` : `${t('入版排期')}：${t('未入版')}`

  async function assign(versionId: number) {
    if (Number.isNaN(versionId) || versionId === (item.versionId || 0)) return
    clearError()
    const rev = useWorkspace.getState().data?.planning?.revision ?? data.planning?.revision ?? 0
    const ok = await run(() => plan({ kind: 'batch', ids: [item.id], versionId }, rev))
    if (ok) {
      const next = data.versions.find(v => v.id === versionId)
      onScheduled(next ? t('{0} 已移入 {1}', item.key, next.name.split(' ')[0]) : t('{0} 已移出版本', item.key))
    }
  }

  if (locked) {
    return (
      <span className={styles.colSchedule}>
        <Tip content={tipText}>
          <span className={styles.scheduleChip} data-empty={!version || undefined} aria-label={display}>
            {version?.state === 'released' && <LockKeyhole size={11} aria-hidden />}
            <span className="truncate">{display}</span>
          </span>
        </Tip>
      </span>
    )
  }

  const openVersions = data.versions.filter(v => v.state === 'open' || v.id === item.versionId)

  return (
    <span className={styles.colSchedule}>
      <Dropdown>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy}
          isPending={busy}
          tooltip={tipText}
          className={styles.scheduleChip}
          data-empty={!version || undefined}
          aria-label={t('安排版本 · {0}', display)}
        >
          <span className="truncate">{display}</span>
          <ChevronDown size={11} className="shrink-0 opacity-70" aria-hidden />
        </Button>
        <Dropdown.Popover placement="bottom end" className="min-w-56">
          <Dropdown.Menu
            render={renderScrollViewport}
            aria-label={`${item.key} · ${t('入版排期')}`}
            selectionMode="single"
            selectedKeys={[String(item.versionId || 0)]}
            onAction={key => void assign(Number(key))}
          >
            <Dropdown.Section>
              <Header>{item.key} · {t('入版排期')}</Header>
              <Dropdown.Item id="0" key="0" textValue={t('未入版')}>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted">
                  <Layers aria-hidden className="size-3.5 shrink-0 opacity-50" />
                  <span className="truncate text-xs">{t('未入版')}</span>
                </span>
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
              {openVersions.map(v => {
                const rel = v.releaseDate ? v.releaseDate.slice(5).replace('-', '/') : ''
                return (
                  <Dropdown.Item id={String(v.id)} key={String(v.id)} textValue={v.name}>
                    <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Layers aria-hidden className="size-3.5 shrink-0 text-muted" />
                        <span className="truncate text-xs">{v.name}</span>
                      </span>
                      {rel && <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">{rel}</span>}
                    </span>
                    <Dropdown.ItemIndicator />
                  </Dropdown.Item>
                )
              })}
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <ErrorLine message={error} />
    </span>
  )
}

export function PoolIslandRow({
  item,
  data,
  version,
  subIssues,
  bot,
  selected,
  onRead,
  onKeyNav,
  onScheduled,
}: {
  item: Requirement
  data: Workspace
  version?: Version
  subIssues?: Requirement[]
  bot?: TeamActor
  selected: boolean
  onRead: (item: Requirement) => void
  onKeyNav: (key: 'ArrowUp' | 'ArrowDown') => void
  onScheduled: (message: string) => void
}) {
  const commentOnly = useCommentOnly()
  const locked = commentOnly || version?.state === 'released' || item.state === 'canceled'
  const dir = directionOf(item)
  const done = subIssues?.filter(c => c.state === 'done').length ?? 0
  const store = useWorkspace.getState()

  return (
    <article
      id={`requirement-${item.id}`}
      className={styles.row}
      data-selected={selected || undefined}
    >
      <span className={styles.colState}>
        {locked ? (
          <Tip content={t('状态：{0}', requirementStateLabel(item.state))}>
            <span className={styles.iconReadonly}>
              <StateGlyph state={item.state} />
            </span>
          </Tip>
        ) : (
          <RequirementStatusPicker requirement={item} compact className={styles.iconBtn} />
        )}
      </span>

      <button
        type="button"
        id={`requirement-link-${item.id}`}
        aria-current={selected || undefined}
        aria-label={`${t('审阅')} ${item.key} ${item.title}`}
        className={styles.rowMain}
        onClick={() => onRead(item)}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          onKeyNav(event.key)
        }}
      >
        <span className={styles.rowKey}>{item.key}</span>
        <OverflowTip as="span" className={styles.rowTitle}>{item.title}</OverflowTip>
        {!!subIssues?.length && (
          <Tip content={t('子任务完成 {0} / {1}', done, subIssues.length)}>
            <span className={styles.subMeta}>
              <ListTree size={12} aria-hidden />
              {done}/{subIssues.length}
            </span>
          </Tip>
        )}
      </button>

      <div className={styles.rowMeta}>
        <span className={styles.colLine}>
          {locked ? (
            <Tip content={t('业务线：{0}', directionTitle(dir))}>
              <span className={styles.readonlyInline}>
                <DirectionDot direction={dir} className="size-1.5 shrink-0" />
                <span className="truncate">{directionTitle(dir)}</span>
              </span>
            </Tip>
          ) : (
            <DirectionPicker requirement={item} compact className="max-w-full" />
          )}
        </span>

        <InlineScheduleCell item={item} data={data} version={version} locked={locked} onScheduled={onScheduled} />

        <span className={styles.colPrio}>
          {locked ? (
            <Tip content={t('优先级：{0}', priorityLabel(item.priority || 'none'))}>
              <span className={styles.iconReadonly}>
                <PriorityGlyph priority={item.priority} />
              </span>
            </Tip>
          ) : (
            <PriorityPicker requirement={item} compact className={styles.iconBtn} />
          )}
        </span>

        <span className={styles.colOwner}>
          {locked ? (
            <Tip content={t('负责人：{0}', bot?.displayName || item.assignee || t('未指派'))}>
              <span className={styles.readonlyInline}>
                {bot ? (
                  <>
                    <BotCharacterAvatar
                      size={18}
                      avatar={bot.botConfig?.avatar}
                      seed={{ id: bot.id, name: bot.displayName, role: bot.botRole }}
                    />
                    <span className="truncate">{bot.displayName}</span>
                  </>
                ) : (
                  <Person name={item.assignee} />
                )}
              </span>
            </Tip>
          ) : (
            <ActorPicker
              compact
              actorId={item.assigneeActorId}
              value={item.assignee ?? ''}
              squadId={item.squadId ?? 0}
              className="w-full"
              onChange={(assignee, assigneeActorId) =>
                void store.saveRequirementEdit(item.id, { assignee, assigneeActorId, revision: item.revision })}
            />
          )}
        </span>
      </div>
    </article>
  )
}
