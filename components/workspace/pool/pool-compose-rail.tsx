import { Circle, CircleDot, FolderGit2, Plus, SlidersHorizontal, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { ProjectFieldset } from '@/components/editors/project-fieldset'
import { HumanField } from '@/components/editors/requirement-people'
import type { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { VersionDatePicker } from '@/components/editors/version-date-picker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tip } from '@/components/ui/tip'
import { useTeamStore } from '@/lib/cloud/team-store'
import { PRIORITIES, REQUIREMENT_STATES, VERSION_HEALTHS } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Version, Workspace } from '@/lib/mygo'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { ActorPicker } from '../shared/actor-picker'
import { PriorityGlyph } from '../shared/priority-picker'
import { SquadPicker } from '../shared/squad-picker'
import { StateGlyph } from '../shared/status'
import { resolveDate, type Method } from './planning'
import styles from './pool-compose.module.scss'
import railStyles from './pool-compose-rail.module.scss'

type Form = ReturnType<typeof useRequirementDraft>

function PropertyChoice({ value, label, onChange, priority }: {
  value: string; label: string; onChange: (value: string) => void; priority?: boolean
}) {
  const choices = priority ? PRIORITIES : REQUIREMENT_STATES
  return <div className={railStyles.row}>
    <span>{label}</span>
    <Select className={styles.choice} value={value} aria-label={label} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        {priority ? <PriorityGlyph priority={value} /> : <StateGlyph state={value} />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">{choices.map(item =>
        <SelectItem key={item.id} value={item.id} textValue={item.label}>{item.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>
}

function AssignmentDetails({ data, form }: { data: Workspace; form: Form }) {
  const { draft, update, links, setProjects, error } = form
  const [dialog, setDialog] = useState<'projects' | 'people'>()
  const projects = dialog === 'projects'
  const owner = data.planning?.lines.find(line => line.id === draft.businessLineId)?.ownerId
  return <>
    {(data.projects.length > 0 || isLocalGitAvailable() || links.length > 0) && <>
      <div className={railStyles.row}>
        <span>{t('关联项目')}</span>
        <Button type="button" size="xs" variant="ghost" className="text-accent-soft-foreground" aria-label={t('添加关联项目')}
          onClick={() => setDialog('projects')}><Plus aria-hidden />{t('添加')}</Button>
      </div>
      {links.map(link => <div key={link.draftId} className={railStyles.project}>
        <Tip content={link.path}>
          <button type="button" onClick={() => setDialog('projects')}>
            <FolderGit2 size={14} aria-hidden /><span className="truncate">{link.projectName || link.path}</span>
          </button>
        </Tip>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={t('移除 {0}', link.projectName || link.path)}
          onClick={() => setProjects(links.filter(item => item.draftId !== link.draftId))}><X aria-hidden /></Button>
      </div>)}
    </>}
    <Button type="button" size="xs" variant="ghost" className={railStyles.extra} onClick={() => setDialog('people')}>
      <SlidersHorizontal aria-hidden />{t('交接与来源')}
    </Button>
    <Dialog open={!!dialog} onOpenChange={open => { if (!open) setDialog(undefined) }}>
      <DialogContent size={projects ? 'lg' : 'md'} scroll="inside">
        <DialogHeader><DialogTitle>{projects ? t('关联项目') : t('交接与来源')}</DialogTitle></DialogHeader>
        <DialogBody>
          {projects ? <ProjectFieldset projects={data.projects} requirements={data.requirements} links={links} onChange={setProjects} error={error} />
            : <div className="grid min-w-0 gap-3">
              <HumanField id="pool-product" label={t('产品确认人')} versionId={draft.versionId} value={draft.productActorId}
                preferred={owner} onChange={productActorId => update({ productActorId })} />
              <HumanField id="pool-engineer" label={t('研发接收人')} versionId={draft.versionId} value={draft.engineerId}
                preferred={draft.assigneeActorId} onChange={engineerId => update({ engineerId })} />
              <Field id="pool-url" label={t('原始需求链接')}><Input type="url" id="pool-url" value={draft.sourceUrl}
                onChange={e => update({ sourceUrl: e.target.value })} /></Field>
            </div>}
        </DialogBody>
        <DialogFooter><Button type="button" size="sm" onClick={() => setDialog(undefined)}>{t('完成')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}

const shortDate = (value: string) => value.slice(5).replace('-', '/')

function ScheduleChoice({ version, active, onClick }: { version?: Version; active: boolean; onClick: () => void }) {
  const start = version?.startDate
  const end = version?.releaseDate
  const date = start && end ? shortDate(start) + ' — ' + shortDate(end)
    : start ? shortDate(start) + t(' 开始') : end ? shortDate(end) + t(' 发布') : t('未定日期')
  const label = version ? t('选择 {0}，{1} 至 {2}', version.name, start || t('未定开始日期'), end || t('未定发布日期')) : t('暂不入版')
  const health = VERSION_HEALTHS.find(row => row.id === version?.health && row.id !== 'on_track')
  const Icon = active ? CircleDot : Circle
  return <Tip content={label}>
    <button type="button" className={railStyles.version} aria-label={label} aria-pressed={active} onClick={onClick}>
      <Icon size={14} aria-hidden />
      <span className={railStyles.verText}>
        <span className={railStyles.verName}>{version?.name ?? t('暂不入版')}</span>
        {version && <small className={railStyles.verDate}>{date}</small>}
      </span>
      {health && <span className={railStyles.risk}>{health.label}</span>}
    </button>
  </Tip>
}

function ScheduleConflict({ date, version, method, choose }: {
  date: string; version: Version; method: Method; choose: (method: Method) => void
}) {
  const warning = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    warning.current?.scrollIntoView({ block: 'nearest' })
  }, [date, version.id])
  const choices = [
    { id: 'keep', label: t('保留并标记') },
    { id: 'clamp', label: t('调整到 {0}', resolveDate(date, version, 'clamp')) },
    { id: 'clear', label: t('清空计划日') },
  ] as const
  return <div className={railStyles.warning} ref={warning}>
    <p role="alert">{t('计划日 {0} 超出版本范围', date)}</p>
    <div role="group" aria-label={t('越界日期处理方式')}>
      {choices.map(({ id, label }) => <button type="button" key={id} aria-pressed={id === method} onClick={() => choose(id)}>
        {label}
      </button>)}
    </div>
  </div>
}

export function ComposeSubmitFooter({ expired, error = '', pending, blocked, invalid, method, submitVariant = 'default' }: {
  expired: boolean; error?: string; pending: boolean; blocked?: boolean; invalid: boolean; method: Method; submitVariant?: 'default' | 'outline'
}) {
  return <footer className={railStyles.submit}>
    <ErrorLine message={expired ? t('目标版本不可用，请重新选择') : error} />
    <Button type="submit" variant={submitVariant} isPending={pending} disabled={pending || blocked || expired || (invalid && !method)}>{t('创建需求')}</Button>
  </footer>
}

export function PoolComposeRail({ data, form, version, invalid, method, choose, pending, blocked, floating, hideFooter, submitVariant = 'default' }: {
  data: Workspace; form: Form; version?: Version; invalid: boolean
  method: Method; choose: (method: Method) => void; pending: boolean; blocked?: boolean; floating?: boolean; hideFooter?: boolean
  submitVariant?: 'default' | 'outline'
}) {
  const { draft, update, error } = form
  const hasSquads = useTeamStore(s => s.squads.length > 0)
  const date = draft.plannedDate || ''
  const expired = !!draft.versionId && !version
  function select(versionId: number) {
    if (versionId === draft.versionId) return
    update({ versionId })
    choose(undefined)
  }
  return <aside className={railStyles.rail} aria-label={t('属性与排期')}>
    <ScrollArea className="min-h-0 flex-1" viewportProps={{ size: 0, className: railStyles.scroll }}>
      <fieldset disabled={pending || blocked} inert={blocked} className="min-w-0">
        {!floating && <h3>{t('需求属性')}</h3>}
        <PropertyChoice label={t('状态')} value={draft.state} onChange={state => update({ state })} />
        <PropertyChoice label={t('优先级')} priority value={draft.priority} onChange={priority => update({ priority })} />
        <div className={railStyles.row}><span>{t('负责人')}</span>
          <ActorPicker value={draft.assignee} actorId={draft.assigneeActorId} squadId={draft.squadId}
            onChange={(assignee, assigneeActorId) => update({ assignee, assigneeActorId })} />
        </div>
        {hasSquads && <div className={railStyles.row}><span>{t('小队')}</span>
          <SquadPicker value={draft.squadId} onChange={squadId => update({ squadId })} />
        </div>}
        <div className={railStyles.row}><label htmlFor="request-date">{t('计划日期')}</label>
          <div className={railStyles.date}>
            <VersionDatePicker compact id="request-date" label={t('计划日期')} value={date} emptyLabel={t('未设置')}
              onChange={plannedDate => { choose(undefined); update({ plannedDate }) }} />
            {date && <Button type="button" size="icon-xs" variant="ghost" aria-label={t('清除计划日期')}
              onClick={() => { choose(undefined); update({ plannedDate: '' }) }}><X aria-hidden /></Button>}
          </div>
        </div>
        <AssignmentDetails data={data} form={form} />
        <h3>{t('入版排期')}</h3>
        <ScheduleChoice active={!draft.versionId} onClick={() => select(0)} />
        {data.versions.filter(v => v.state === 'open').map(v =>
          <ScheduleChoice key={v.id} active={draft.versionId === v.id} version={v} onClick={() => select(v.id)} />)}
        {invalid && version && <ScheduleConflict date={date} version={version} method={method} choose={choose} />}
      </fieldset>
    </ScrollArea>
    {!hideFooter && <ComposeSubmitFooter expired={expired} error={error} pending={pending} blocked={blocked} invalid={invalid} method={method} submitVariant={submitVariant} />}
  </aside>
}
