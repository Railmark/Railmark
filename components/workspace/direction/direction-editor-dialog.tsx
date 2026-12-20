'use client'

import { t } from '../../../lib/i18n'
import { Switch } from '@heroui/react/switch'
import { Archive, ArchiveRestore, Check, Pin } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  BUSINESS_LINE_TONE_LIST,
  hashDirectionTone,
  normalizeDirectionName,
  useBusinessLines,
  type BusinessLineSummary,
  type BusinessLineToneId,
} from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { SUGGESTED_BUSINESS_LINES } from '../../../lib/constants'
import { plan } from '../../../lib/planning/actions'
import { normalize } from '../../../lib/planning/workspace'
import { cn, readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { Textarea } from '../../ui/textarea'
import { ActorPicker } from '../shared/actor-picker'
import { ReloadPlanning } from './reload-planning'
import { LegacyDirectory } from './legacy-directory'

export function DirectionEditorDialog({
  open,
  editing,
  existingNames,
  onClose,
  onSaved,
}: {
  open: boolean
  editing?: BusinessLineSummary
  existingNames: string[]
  onClose: () => void
  onSaved: (name: string) => void
}) {
  const [closing, setClosing] = useState(false)
  const squads = useTeamStore(state => state.squads)
  const upsertLine = useBusinessLines(state => state.upsertLine)
  const data = useWorkspace(state => state.data)
  const [revision, setRevision] = useState(data?.planning?.revision ?? 0)
  const [ownerId, setOwnerId] = useState(editing?.ownerId ?? 0)
  const owner = useTeamStore(state => state.actors.find(actor => actor.id === ownerId))
  const latest = data?.planning?.lines.find(line => line.id === editing?.id)

  const initialName = editing?.name ?? ''
  const [name, setName] = useState(initialName)
  const [tone, setTone] = useState<BusinessLineToneId>(editing?.tone ?? 'indigo')
  const [toneTouched, setToneTouched] = useState(Boolean(editing))
  const [description, setDescription] = useState(editing?.description ?? '')
  const [pinned, setPinned] = useState(Boolean(editing?.pinned))
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const fieldsChanged = normalize(name) !== initialName || description.trim() !== (editing?.description ?? '')
    || (editing ? tone !== editing.tone : toneTouched) || ownerId !== (editing?.ownerId ?? 0)
  const pinChanged = pinned !== Boolean(editing?.pinned)
  const existingSet = new Set(existingNames.map(normalize))
  const quickSuggestions = [
    ...squads.map(s => normalizeDirectionName(s.name)),
    ...SUGGESTED_BUSINESS_LINES,
  ].filter((item, idx, arr) => item && !existingSet.has(item) && arr.indexOf(item) === idx).slice(0, 6)

  function handleNameChange(value: string): void {
    setName(value)
    setError('')
    if (!toneTouched && value.trim()) {
      setTone(hashDirectionTone(value))
    }
  }

  async function save(changeArchive = false): Promise<void> {
    if (busy || closing) return
    const clean = normalize(name)
    if (!clean) return setError(t('请填写业务线名称'))
    if (existingNames.some(item => item !== initialName && normalize(item).toLowerCase() === clean.toLowerCase())) return setError(t('该业务线名称已存在'))
    if (editing && !editing.id) return setError(t('历史关联待核对，请刷新后再编辑。'))
    const line = {
      id: editing?.id ?? 0, name: clean, description: description.trim(), tone, ownerId,
      archivedAt: changeArchive ? (editing?.archivedAt ? '' : new Date().toISOString()) : latest?.archivedAt ?? editing?.archivedAt ?? '',
    }
    const changed = changeArchive || !editing || fieldsChanged
    setBusy(true)
    setError('')
    try {
      if (changed) await plan({ kind: 'line', line }, revision)
      const savedName = changed ? clean : latest?.name ?? clean
      if (pinChanged) upsertLine({ name: savedName, pinned })
      onSaved(savedName)
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!confirmArchive) void save()
  }

  return (
    <Dialog open={open && !closing} onOpenChange={next => { if (!next && !busy) setClosing(true) }}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={() => { if (closing) onClose() }}>
        <DialogHeader>
          <DialogTitle>{editing ? t('编辑业务线') : t('新建业务线')}</DialogTitle>
          <DialogDescription>
            {editing
              ? t('改名后，原有需求与版本计划仍归这条业务线。')
              : t('先建业务线，之后可以逐版登记目标、安排需求。')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} data-workspace-dirty={fieldsChanged || pinChanged} className="flex min-h-0 flex-col gap-3 pt-2">
          <DialogBody className="space-y-3.5">
            <Field id="direction-name" label={t('业务线名称')} required>
              <Input
                id="direction-name"
                autoFocus
                required
                placeholder={t('例如 核心交易、支付结算、AI 与自动化')}
                value={name}
                onChange={event => handleNameChange(event.target.value)}
              />
            </Field>

            {!editing && <LegacyDirectory existing={existingSet} onFill={line => {
              handleNameChange(line.name)
              setDescription(line.description)
              setTone(line.tone)
              setToneTouched(true)
            }} />}

            {!editing && quickSuggestions.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-muted">{t('快速填入')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {quickSuggestions.map(suggestion => (
                    <Button
                      key={suggestion}
                      type="button"
                      size="xs"
                      variant={normalizeDirectionName(name) === suggestion ? 'secondary' : 'outline'}
                      className="h-6 rounded-full px-2.5 text-[11px]"
                      onClick={() => handleNameChange(suggestion)}
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-foreground">{t('标识色')}</span>
              <div role="group" aria-label={t('选择业务线标识色')} className="flex flex-wrap gap-1.5">
                {BUSINESS_LINE_TONE_LIST.map(item => {
                  const selected = tone === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.label}
                      aria-pressed={selected}
                      onClick={() => {
                        setTone(item.id)
                        setToneTouched(true)
                      }}
                      style={{ backgroundColor: selected ? item.bg : undefined, borderColor: selected ? item.dot : undefined }}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs transition-colors',
                        'hover:bg-default/60',
                        selected ? 'font-medium text-foreground' : 'text-muted',
                      )}
                    >
                      <span aria-hidden="true" style={{ backgroundColor: item.dot }} className="size-2.5 rounded-full" />
                      <span>{item.label}</span>
                      {selected && <Check aria-hidden="true" className="size-3 text-foreground" />}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="shrink-0 text-xs font-medium">{t('业务线负责人')}</span>
              <ActorPicker humansOnly actorId={ownerId} value={owner?.displayName ?? (ownerId ? t('待核对') : '')}
                disabled={busy} onChange={(_, id) => setOwnerId(id)} />
            </div>

            <Field id="direction-desc" label={t('职责说明')} hint={t('选填')}>
              <Textarea
                id="direction-desc"
                rows={2}
                className="resize-none"
                placeholder={t('简述该业务线负责的产品模块或目标范围')}
                value={description}
                onChange={event => setDescription(event.target.value)}
              />
            </Field>

            <div className="flex items-center justify-between rounded-lg border border-border/70 bg-[var(--surface-lane)] px-3 py-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Pin aria-hidden="true" className="size-3.5 text-muted" />
                <span>{t('在侧栏与工作台置顶展示')}</span>
              </span>
              <Switch
                size="sm"
                isSelected={pinned}
                isDisabled={busy}
                aria-label={t('在侧栏与工作台置顶展示')}
                onChange={setPinned}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                </Switch.Content>
              </Switch>
            </div>

            <ErrorLine message={error} />
            {error && revision === data?.planning?.revision && <ReloadPlanning />}
            {error && data?.planning && revision !== data.planning.revision && (
              <div className="space-y-2 text-xs wrap-anywhere">
                {latest && <p>{t('当前业务线为「{0}」', latest.name)}，{latest.archivedAt ? t('已归档') : t('使用中')}{t('，负责人 #')}{latest.ownerId || t('未指定')}。{latest.description}</p>}
                <Button type="button" variant="outline" size="xs" onClick={() => {
                  setRevision(data.planning!.revision)
                  setError('')
                }}>{t('保留草稿，按最新修订重试')}</Button>
              </div>
            )}
          </DialogBody>
          <DialogFooter className="flex-wrap items-center justify-between gap-2">
            {editing && confirmArchive ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted">
                  {t('保留')} {editing.total} {t('条需求和历史计划')}
                </span>
                <div className="ms-auto flex items-center gap-1.5">
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmArchive(false)}>
                    {t('保留')}
                  </Button>
                  <Button type="button" size="sm" isPending={busy} disabled={busy} onClick={() => void save(true)}>
                    {t('确认归档')}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {editing && (
                  <Button type="button" variant="ghost" size="xs" disabled={busy}
                    className="me-auto text-muted hover:text-foreground"
                    onClick={() => editing.archivedAt ? void save(true) : setConfirmArchive(true)}>
                    {editing.archivedAt ? <><ArchiveRestore />{t('恢复业务线')}</> : <><Archive />{t('归档业务线')}</>}
                  </Button>
                )}
                <div className="ms-auto flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setClosing(true)}>
                    {t('取消')}
                  </Button>
                  <Button type="submit" size="sm" isPending={busy} disabled={busy || !name.trim()}>
                    {editing ? t('保存修改') : t('创建业务线')}
                  </Button>
                </div>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
