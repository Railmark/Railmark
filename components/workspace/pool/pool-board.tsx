import { ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { format } from 'date-fns'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { REQUIREMENT_STATES } from '@/lib/constants'
import type { Requirement, Version } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { StateGlyph } from '../shared/status'
import { useAsyncAction } from '../shared/use-async-action'
import { PoolSort, Ticket } from './pool-queue'
import styles from './surfaces.module.scss'

export function PoolBoard({ rows, versions, selected, byDate, onSort, state, onState, onRead, onCreate }: {
  rows: Requirement[], versions: Map<number, Version>, selected: number, byDate: boolean, onSort: (byDate: boolean) => void,
  state: string, onState: (state: string) => void, onRead: (item: Requirement) => void, onCreate?: (state: string) => void
}) {
  const [dragging, drag] = useState<number>()
  const [target, setTarget] = useState('')
  const [limits, setLimits] = useState<Record<string, number>>({})
  const { run, error, busy } = useAsyncAction()
  const today = format(new Date(), 'yyyy-MM-dd')
  const pending = rows.filter(r => !r.versionId).length
  const columns = REQUIREMENT_STATES.filter(s => state === 'all' || state === s.id ||
    (state === 'open' && s.id !== 'done' && s.id !== 'canceled') || rows.some(r => r.state === s.id))
  const canMove = (r: Requirement) => !r.versionId || versions.get(r.versionId)?.state === 'open'
  function drop(state: string) {
    const req = rows.find(r => r.id === dragging)
    drag(undefined)
    setTarget('')
    if (req && canMove(req) && req.state !== state)
      void run(() => useWorkspace.getState().moveRequirementState(req.id, state, req.sortOrder, req.revision))
  }
  return <section className={styles.scene} aria-label={t('状态看板')}>
    <header className={styles.head}>
      <h2>{state === 'open' ? t('未完成') : t('主需求')} {rows.length}</h2>
      <span className="border-s border-separator ps-3">{t('待排期')} {pending}</span><span>{t('已入版')} {rows.length - pending}</span>
      <div className="ms-auto flex items-center gap-3">
        {['open', 'all'].includes(state) && <Checkbox isSelected={state === 'all'} onChange={v => onState(v ? 'all' : 'open')}>
          <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
            <span className="text-xs text-muted">{t('显示已完成和已取消')}</span></Checkbox.Content>
        </Checkbox>}
        <PoolSort byDate={byDate} onSort={onSort} />
      </div>
    </header>
    <ErrorLine message={error} />
    <ScrollViewport orientation="horizontal" className={styles.lanes}>
      {columns.map(col => {
        const items = rows.filter(i => i.state === col.id)
        const limit = limits[col.id] || 40
        return <section key={col.id} aria-label={col.label} data-over={target === col.id}
          onDragOver={e => { if (dragging) { e.preventDefault(); setTarget(col.id) } }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setTarget('') }}
          onDrop={e => { e.preventDefault(); drop(col.id) }}>
          <h3><StateGlyph state={col.id} />{col.label}<span>{items.length}</span>
            {onCreate && <Button className="ms-auto" size="icon-xs" variant="ghost" title={t('在{0}新建需求', col.label)}
              onClick={() => onCreate(col.id)}><Plus aria-hidden /></Button>}
          </h3>
          <div className={styles.stack}>
            {items.slice(0, limit).map(r => <button type="button" key={r.id} aria-current={selected === r.id}
              draggable={!busy && canMove(r)} onClick={() => onRead(r)} data-dragging={dragging === r.id}
              onDragStart={e => { drag(r.id); e.dataTransfer.setData('text/plain', r.key) }}
              onDragEnd={() => { drag(undefined); setTarget('') }}>
              <Ticket item={r} version={versions.get(r.versionId)} compact today={today} />
            </button>)}
            {items.length > limit && <Button variant="ghost" size="xs" onClick={() => setLimits({ ...limits, [col.id]: limit + 40 })}>{t('显示更多')}</Button>}
            {!items.length && <p className="p-4 text-center text-muted">{t('暂无需求')}</p>}
          </div>
        </section>
      })}
    </ScrollViewport>
  </section>
}
