import { useRef, useState } from 'react'
import { MessageSquareShare, ListPlus, FilePenLine, FilePlus2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTeamStore } from '@/lib/cloud/team-store'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { currentMember } from '@/lib/collab/plan'
import { useWorkspace } from '@/lib/workspace-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { appendAdvice, changedDocument, frozenDocument, linkedIssue, type Destination } from '@/lib/consult/adopt'
import type { Comment } from '@/lib/discussion/types'
import type { Requirement, SaveRequirementInput } from '@/lib/mygo'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import type { Thread } from '../discussion/use-discussion'
import { Transfer } from './transfer'

interface Props { row: Comment, thread: Thread, frozen: boolean }

export function Suggestion({ row, thread, frozen }: Props) {
  const data = useWorkspace(s => s.data)
  const item = data?.requirements.find(r => r.id === row.requirementId)
  const [destination, choose] = useState<Destination>()
  const [message, notify] = useState('')
  const { cloud, member } = currentMember(useTeamStore())
  if (!item || !data || (cloud && !member)) return null
  const locked = frozen || frozenDocument(item, data)
  const root = thread.rows.find(r => r.id === row.rootId)
  const original = root?.anchor?.map(p => p.text).join('\n') || ''
  const current = thread.locations.get(row.rootId)?.map(p => p.current ?? t('（无法定位）')).join('\n')
  return <>
    <div className="mt-1 flex flex-wrap gap-1">
      {locked ? <Button size="xs" variant="outline" onClick={() => choose('related')}>
        <FilePlus2 />{t('创建关联需求')}</Button> : <>
        <Button size="xs" variant="outline" onClick={() => choose('acceptance')}><FilePenLine />{t('预览建议')}</Button>
        {!item.parentId && <Button size="xs" variant="ghost" onClick={() => choose('child')}><ListPlus />{t('新建子任务')}</Button>}
        <Button size="xs" variant="ghost" onClick={() => choose('session')}><MessageSquareShare />{t('转到协作空间')}</Button>
      </>}
    </div>
    {message && <p className="mt-1 text-xs text-muted" role="status">{message}</p>}
    {destination && <Preview item={item} original={original} current={current} row={row} target={destination}
      close={msg => { choose(undefined); notify(msg ?? '') }} />}
  </>
}

function Preview({ item, original, current, row, target, close }: {
  item: Requirement; original: string; current?: string; row: Comment; target: Destination; close: (msg?: string) => void
}) {
  const [base, rebase] = useState(item)
  const [mode, choose] = useState(target)
  const [parts] = useState(() => row.body.split(/\r?\n/).map(v => v.trim()).filter(Boolean))
  const [selected, select] = useState(parts.map(() => true))
  const [title, rename] = useState(item.title)
  const [draft, edit] = useState([original, row.body].filter(Boolean).join('\n\n'))
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const token = useRef(generation())
  const previous = useRef<{ signature: string, id: string, input: SaveRequirementInput } | null>(null)
  const lines = useWorkspace(s => s.data?.planning?.lines)?.filter(l => !l.archivedAt) ?? []
  const [lineId, changeLine] = useState(item.businessLineId)
  const line = lines.find(l => l.id === lineId)
  const create = mode === 'related' || mode === 'child'
  const values = parts.filter((_,i) => selected[i])
  const label = mode === 'session' ? t('转到协作空间') : mode === 'related' ? t('创建关联需求')
    : mode === 'child' ? t('新建子任务') : t('预览建议')
  async function save() {
    if (busy || mode === 'session') return
    setBusy(true)
    fail('')
    try {
      ensureCurrent(token.current)
      const data = await WorkspaceAdapter.loadWorkspace()
      ensureCurrent(token.current)
      const latest = data.requirements.find(r => r.id === item.id)
      if (!latest) throw Error(t('需求已不存在'))
      const { cloud, member } = currentMember()
      if (cloud && !member) throw Error(t('当前账号尚未绑定团队成员席位'))
      if (mode !== 'related' && frozenDocument(latest, data)) throw Error(t('需求已冻结，仍可继续评论'))
      const signature = JSON.stringify([base.id, base.revision, mode, title, draft, values, line?.id])
      const prior = cloud && previous.current?.signature === signature ? previous.current : undefined
      if (!prior && changedDocument(base, latest)) {
        rebase(latest)
        throw Error(t('正文已变化，请重新核对后确认'))
      }
      if (mode === 'child' && !latest.direction.trim()) throw Error(t('请先为原需求补充业务线'))
      const input = prior?.input ?? (mode === 'child' || mode === 'related'
        ? linkedIssue(latest, title, [draft.trim()], mode === 'child', row.rootId,
            mode === 'related' ? line?.name : latest.direction, mode === 'related' ? line?.id : latest.businessLineId)
        : { ...latest, ...appendAdvice(latest, values, mode) })
      previous.current = prior || { signature, input, id: crypto.randomUUID() }
      let id: number
      try {
        id = await WorkspaceAdapter.saveRequirement(input, previous.current.id)
      } catch (problem) {
        // An ambiguous network failure keeps the original key and generated block IDs.
        // A definitive revision rejection requires a new preview.
        if (/修订冲突|revision conflict/i.test(readableError(problem))) previous.current = null
        throw problem
      }
      ensureCurrent(token.current)
      try { await useWorkspace.getState().reload() }
      catch { close(t('已保存，请刷新查看')); return }
      const updated = useWorkspace.getState().data?.requirements.find(r => r.id === id)
      close(create ? t('已创建 {0}', updated?.key ?? '#' + id) : mode === 'acceptance' ? t('已添加到验收标准') : t('已添加到需求背景'))
    } catch (e) { fail(readableError(e)) }
    finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent size="lg">
      <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
      <DialogBody>
        <div className="grid min-w-0 gap-3 text-[13px] leading-relaxed [overflow-wrap:anywhere]">
          <strong>{base.key} · {base.title}</strong>
          {original && <blockquote className="whitespace-pre-wrap rounded-xl bg-surface-secondary px-3 py-2 text-muted">
            {original}{current !== original && <><br /><strong>{t('当前原文')}</strong>　{current || '—'}</>}
          </blockquote>}
          {error && <p role="alert" className="text-danger">{error}</p>}
          {changedDocument(item, base) && <p className="whitespace-pre-wrap">{[base.background,base.implementation,base.scope,base.acceptance].filter(Boolean).join('\n')}</p>}
          {mode === 'session' ? <Transfer item={base} row={row} original={original} /> : create ? <>
            <label className="grid gap-1">{t('需求标题')}<Input value={title} onChange={e => rename(e.target.value)} /></label>
            {mode === 'related' && <label className="grid gap-1">{t('业务线')}
              <select className="rounded-full bg-surface-secondary px-3 py-2" value={line?.id || ''} onChange={e => changeLine(+e.target.value)}>
                <option value="">{t('选择业务线')}</option>
                {lines.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>}
            <label className="grid gap-1">{t('需求描述')}<Textarea rows={5} value={draft} onChange={e => edit(e.target.value)} /></label>
          </> : <>
            <div className="flex flex-wrap gap-1">
              {(['acceptance','background'] as const).map(kind => <Button size="xs" key={kind} aria-pressed={mode === kind}
                variant={mode === kind ? 'secondary' : 'ghost'} onClick={() => choose(kind)}>
                {kind === 'acceptance' ? t('追加到验收标准') : t('追加到需求背景')}</Button>)}
            </div>
            <div className="grid gap-2">
              {parts.map((part, i) => <label key={i} className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 shrink-0 accent-accent" checked={selected[i]}
                  onChange={() => select(selected.map((v,k) => k === i ? !v : v))} />{part}
              </label>)}
            </div>
          </>}
        </div>
      </DialogBody>
      {mode !== 'session' && <DialogFooter>
        <Button variant="ghost" onClick={() => close()} disabled={busy}>{t('取消')}</Button>
        <Button isPending={busy} disabled={busy || (create ? !title.trim() || !draft.trim() || mode === 'related' && !line : !values.length)}
          onClick={() => void save()}>{create ? t('确认创建') : t('确认追加 {0} 项', values.length)}</Button>
      </DialogFooter>}
    </DialogContent>
  </Dialog>
}
