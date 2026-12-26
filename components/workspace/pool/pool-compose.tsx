import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowLeft, CalendarDays, Plus, Sparkles, SquarePen } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { generation } from '@/lib/cloud/scope'
import { PRIORITIES, REQUIREMENT_CATEGORIES, REQUIREMENT_STATES } from '@/lib/constants'
import type { Workspace } from '@/lib/mygo'
import { outside } from '@/lib/planning/workspace'
import { isLocalGitAvailable, WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { DocumentImport } from '@/components/automation/document-import'
import { HumanField } from '@/components/editors/requirement-people'
import { ProjectFieldset } from '@/components/editors/project-fieldset'
import { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Textarea } from '@/components/ui/textarea'
import { ActorPicker } from '../shared/actor-picker'
import { SquadPicker } from '../shared/squad-picker'
import type { VersionFilters } from '../version/version-list-state'
import { resolveDate, type Method } from './planning'
import { ConflictLink, DateConflict, Timeline } from './timeline'
import styles from './pool.module.scss'

export function PoolCompose({ data, preset, visible, paneToggle, onStash, onCancel, onCreated, onBrowserSettings }: {
  data: Workspace, preset: VersionFilters, visible: boolean, paneToggle?: ReactNode, onStash: () => void, onCancel: () => void,
  onCreated: (id: number, refreshed: boolean) => void, onBrowserSettings?: () => void
}) {
  const squad = useTeamStore(s => s.squads.find(row => row.id === preset.squadId))
  const hasSquads = useTeamStore(s => !!s.squads.length)
  const actor = useTeamStore(s => s.actors.find(a => a.enabled && a.id === preset.actorId))
  const lines = (data.planning?.lines ?? []).filter(l => !l.archivedAt)
  const line = lines.find(l => preset.direction === 'line:' + l.id || preset.direction === l.name)
  const versions = data.versions.filter(v => v.state === 'open')
  const { draft, update, links, setProjects, save, busy, error, dirty } = useRequirementDraft(
    versions.find(v => v.id === preset.targetVersionId)?.id || 0, data.projects, undefined, line?.name, squad?.id, {
      state: REQUIREMENT_STATES.some(s => s.id === preset.state) ? preset.state : 'backlog',
      category: preset.category === 'technical' ? 'technical' : 'business',
      priority: preset.priority === 'all' ? 'medium' : preset.priority,
      businessLineId: line?.id || 0, assignee: actor?.displayName || '', assigneeActorId: actor?.id,
    })
  const [customLine, setCustomLine] = useState(false)
  const canCreateLine = useTeamStore(s => s.teams.find(t => t.id === s.activeTeamId)?.role !== 'member')
  const [method, choose] = useState<Method>()
  const [importing, setImporting] = useState(false)
  const [footer, setFooter] = useState<HTMLDivElement | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [saved, setSaved] = useState(false)
  const title = useRef<HTMLInputElement>(null)
  const submitKey = useRef<{ sig: string, key: string }>({ sig: '', key: '' })
  const version = versions.find(v => v.id === draft.versionId)
  const expired = !!draft.versionId && !version
  const invalid = version && outside(draft.plannedDate || '', version)
  const blocked = !draft.title.trim() || expired || !!(invalid && !method)
  const pending = busy || refreshing
  const select = (versionId: number) => { update({ versionId }); choose(undefined) }
  const date = resolveDate(draft.plannedDate || '', version, method)
  useLayoutEffect(() => {
    if (visible && !importing) {
      setSaved(false)
      title.current?.focus({ preventScroll: true })
    }
  }, [visible, importing])
  async function create() {
    if (blocked || pending) return
    const token = generation()
    const sig = JSON.stringify({ draft, links, date })
    if (submitKey.current.sig !== sig) submitKey.current = { sig, key: crypto.randomUUID() }
    const id = await save(input => WorkspaceAdapter.saveRequirement({ ...input, plannedDate: date }, submitKey.current.key))
    if (!id || generation() !== token) return
    setRefreshing(true)
    setSaved(true)
    const refreshed = await useWorkspace.getState().reload().then(() => true, () => false)
    if (generation() === token) {
      setRefreshing(false)
      onCreated(id, refreshed)
    }
  }
  return <section className={styles.panel} aria-label={t('新建需求')} hidden={!visible} aria-busy={pending}>
    <header className={styles.bar}>
      {paneToggle}
      <SquarePen size={14} aria-hidden /><h2 className="me-auto">{importing ? t('解析文档') : t('新建需求')}</h2>
      {isLocalGitAvailable() && <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={() => setImporting(!importing)}>
        {importing ? <><ArrowLeft aria-hidden />{t('返回表单')}</> : <><Sparkles aria-hidden />{t('AI 解析文档')}</>}</Button>}
      <span className={styles.draftNote}>{t('草稿仅保留在当前需求池')}</span>
      <Button type="button" variant="ghost" size="xs" disabled={pending} className={styles.stash} onClick={onStash}>
        <ArrowLeft aria-hidden />{t('收起并保留草稿')}
      </Button>
    </header>
    {importing ? <>
      <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ size: 0, className: `${styles.body} rm-enter` }}><DocumentImport current={draft} footer={footer} onOpenSettings={onBrowserSettings}
        onApply={fields => { update(fields); setImporting(false) }} /></ScrollArea>
      <div className={styles.footer} ref={setFooter} />
    </> : <form noValidate className={styles.form} data-workspace-dirty={dirty && !saved} onSubmit={e => {
      e.preventDefault()
      if (!draft.title.trim()) { title.current?.focus(); return }
      void create()
    }}>
      <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ size: 0, className: `${styles.body} rm-enter` }}>
        <fieldset className="min-w-0" disabled={pending}>
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-sm font-semibold text-danger" aria-hidden="true">*</span>
            <input id={visible ? 'request-title' : undefined} ref={title} className={styles.title} required aria-label={t('需求标题')}
              value={draft.title} placeholder={t('填写需求标题')} onChange={e => update({ title: e.target.value })} />
          </div>
          <div className={styles.tags}>
            <OptionSelect label={t('需求状态')} className={styles.choice} value={draft.state} onChange={state => update({ state })}
              options={REQUIREMENT_STATES.map(s => ({ value: s.id, label: s.label }))} />
            {customLine ? <div className="flex items-center gap-1">
              <Input aria-label={t('新业务线名称')} className="h-7 w-36 text-xs" placeholder={t('新业务线名称')} value={draft.direction}
                onChange={e => update({ direction: e.target.value, businessLineId: 0 })} />
              <Button type="button" size="xs" variant="ghost" onClick={() => {
                update({ direction: '', businessLineId: 0 })
                setCustomLine(false)
              }}>{t('改选已有')}</Button>
            </div> : <OptionSelect label={t('业务线')} className={styles.choice} value={String(draft.businessLineId || 0)}
              options={[{ value: '0', label: t('未归属业务线') }, ...lines.map(l => ({ value: String(l.id), label: l.name })),
                ...(canCreateLine ? [{ value: 'create', label: t('新建业务线…') }] : [])]}
              onChange={id => {
                setCustomLine(id === 'create')
                update({ businessLineId: Number(id) || 0, direction: lines.find(l => l.id === +id)?.name || '' })
              }} />}
            <OptionSelect label={t('需求类型')} className={styles.choice} value={draft.category} onChange={category => update({ category })}
              options={REQUIREMENT_CATEGORIES.slice(0, 2)} />
          </div>
          <div className={styles.facts}>
            <div><span>{t('经办人')}</span><ActorPicker value={draft.assignee} actorId={draft.assigneeActorId} squadId={draft.squadId}
              onChange={(assignee, assigneeActorId) => update({ assignee, assigneeActorId })} /></div>
            <div><span>{t('优先级')}</span><OptionSelect label={t('优先级')} className={styles.choice} value={draft.priority}
              options={PRIORITIES.map(p => ({ value: p.id, label: p.label }))} onChange={priority => update({ priority })} /></div>
            <div><label htmlFor="request-date">{t('计划日')}</label>
              <div className={styles.dateBox}><input type="date" data-empty={!draft.plannedDate} id="request-date" value={draft.plannedDate || ''} className={styles.date}
                onChange={e => { choose(undefined); update({ plannedDate: e.target.value }) }} />
                <span aria-hidden><CalendarDays size={13} />{t('未定日期')}</span></div></div>
            <div><span>{t('所属版本')}</span>
              <OptionSelect label={t('所属版本')} className={styles.choice} value={String(draft.versionId)} onChange={id => select(+id)}
                options={[{ value: '0', label: t('待排期') }, ...versions.map(v => ({ value: String(v.id), label: v.name }))]} /></div>
          </div>
          <div className={styles.notes}>
            <label>{t('需求背景')}<Textarea rows={3} value={draft.background} placeholder={t('描述遇到的问题和使用场景')}
              onChange={e => update({ background: e.target.value })} /></label>
            <label>{t('验收标准')}<Textarea rows={3} value={draft.acceptance} placeholder={t('写下可以验证的结果')}
              onChange={e => update({ acceptance: e.target.value })} /></label>
          </div>
          <Timeline versions={versions} plans={[draft.plannedDate || '']} value={draft.versionId} onChange={select} />
          <DateConflict version={version} items={[{ key: t('新需求'), plannedDate: draft.plannedDate }]} method={method} choose={choose} />
          <details className={styles.more} onInvalidCapture={e => { e.currentTarget.open = true }}>
            <summary>{t('更多属性、交接与关联项目')}</summary>
            <div className="grid gap-3 @md:grid-cols-2">
              {hasSquads && <div className="col-span-full">{t('归属小队')} <SquadPicker value={draft.squadId} onChange={squadId => update({ squadId })} /></div>}
              <HumanField id="pool-product" label={t('产品确认人')} versionId={draft.versionId} value={draft.productActorId}
                preferred={lines.find(l => l.id === draft.businessLineId)?.ownerId} onChange={productActorId => update({ productActorId })} />
              <HumanField id="pool-engineer" label={t('研发接收人')} versionId={draft.versionId} value={draft.engineerId}
                preferred={draft.assigneeActorId} onChange={engineerId => update({ engineerId })} />
              <Field id="pool-scope" label={t('交付范围')}><Textarea id="pool-scope" value={draft.scope} onChange={e => update({ scope: e.target.value })} /></Field>
              <Field id="pool-implementation" label={t('实现逻辑')}><Textarea id="pool-implementation" value={draft.implementation}
                onChange={e => update({ implementation: e.target.value })} /></Field>
              <Field id="pool-url" label={t('原始需求链接')}><Input type="url" id="pool-url" value={draft.sourceUrl}
                onChange={e => update({ sourceUrl: e.target.value })} /></Field>
            </div>
            {(data.projects.length > 0 || isLocalGitAvailable()) && <ProjectFieldset projects={data.projects}
              requirements={data.requirements} links={links} onChange={setProjects} error={error} />}
          </details>
        </fieldset>
      </ScrollArea>
      <footer className={styles.footer}>
        <ErrorLine message={error} />
        {invalid && !method ? <ConflictLink /> : <span className={`me-auto ${!draft.title.trim() ? 'text-danger' : 'text-muted'}`} role="status">
          {!draft.title.trim() ? t('请先填写需求标题')
          : expired ? t('目标版本不可用，请重新选择')
          : !version ? t('创建后进入待排期队列') : t('移入 {0} · {1}', version.name, date || t('未定日期'))}</span>}
        <Button type="button" variant="ghost" size="xs" onClick={onCancel} disabled={pending}>{t('放弃草稿')}</Button>
        <Button type="submit" size="xs" isPending={pending} disabled={pending || blocked}><Plus aria-hidden />{t('创建需求')}</Button>
      </footer>
    </form>}
  </section>
}
