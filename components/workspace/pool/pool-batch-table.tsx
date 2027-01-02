'use client'

import { Checkbox } from '@heroui/react/checkbox'
import { useMemo, useState, type ReactNode } from 'react'
import type { Selection, SortDescriptor } from 'react-aria-components'
import { priorityRank } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { SortableColumnHeader, Table } from '@/components/ui/table'
import { OverflowTip } from '@/components/ui/tip'
import { Person } from '../dashboard/dashboard-parts'
import { FloatingInspectorTray, FloatingIslandSplit } from '../shared/floating-island-tray'
import { PriorityLabel } from '../shared/priority-picker'
import { StateLabel } from '../shared/status'
import { updateBatchSelection } from './pool-batch-selection'
import styles from './pool-batch-table.module.scss'

export function PoolBatchTable({
  data,
  rows,
  versions,
  checked,
  onCheckedChange,
  inspector,
}: {
  data: Workspace
  rows: Requirement[]
  versions: Map<number, Version>
  checked: Set<number>
  onCheckedChange: (next: Set<number>) => void
  inspector: ReactNode
}) {
  const [sortDescriptor, setSortDescriptor] = useState<SortDescriptor>({
    column: 'priority',
    direction: 'ascending',
  })
  const [limit, setLimit] = useState(50)

  const sorted = useMemo(() => {
    const dir = sortDescriptor.direction === 'descending' ? -1 : 1
    return [...rows].sort((a, b) => {
      switch (sortDescriptor.column) {
        case 'title':
          return a.key.localeCompare(b.key) * dir
        case 'state':
          return a.state.localeCompare(b.state) * dir
        case 'owner':
          return (a.assignee || '').localeCompare(b.assignee || '') * dir
        case 'target': {
          const av = versions.get(a.versionId)?.name ?? 'zz'
          const bv = versions.get(b.versionId)?.name ?? 'zz'
          return (av.localeCompare(bv) || (a.plannedDate || 'zz').localeCompare(b.plannedDate || 'zz')) * dir
        }
        default:
          return (priorityRank(a.priority) - priorityRank(b.priority) || a.id - b.id) * dir
      }
    })
  }, [rows, sortDescriptor, versions])

  const eligibleIds = useMemo(
    () => rows.filter(r => versions.get(r.versionId)?.state !== 'released').map(r => r.id),
    [rows, versions],
  )
  const disabledKeys = useMemo(
    () => new Set(rows.filter(r => versions.get(r.versionId)?.state === 'released').map(r => r.id)),
    [rows, versions],
  )
  const visible = sorted.slice(0, limit)
  const selectedCount = eligibleIds.filter(id => checked.has(id)).length
  const allSelected = selectedCount > 0 && selectedCount === eligibleIds.length

  const visibleIds = visible.filter(r => !disabledKeys.has(r.id)).map(r => r.id)
  const selectedKeys = new Set(visibleIds.filter(id => checked.has(id)))
  const toggleAll = () => onCheckedChange(updateBatchSelection(checked, eligibleIds, !allSelected))
  const toggleLabel = allSelected ? t('取消全选当前结果') : t('全选当前结果')

  function handleSelectionChange(next: Selection) {
    onCheckedChange(next === 'all'
      ? updateBatchSelection(checked, eligibleIds, true)
      : updateBatchSelection(checked, visibleIds, new Set([...next].map(Number))))
  }

  return (
    <FloatingIslandSplit
      inspectorWidth={392}
      className={styles.batchTray}
      table={
        <Table variant="primary" className={styles.tableRoot}>
          <Table.ScrollContainer className={styles.scroll}>
            <Table.Content
              aria-label={t('批量调整需求表')}
              selectionMode="multiple"
              selectedKeys={selectedKeys}
              disabledKeys={disabledKeys}
              onSelectionChange={handleSelectionChange}
              sortDescriptor={sortDescriptor}
              onSortChange={setSortDescriptor}
              className="min-w-[600px]"
            >
              <Table.Header>
                <Table.Column width={44} className="pe-0">
                  <Checkbox aria-label={toggleLabel} slot={null} isSelected={allSelected}
                    isIndeterminate={!allSelected && selectedCount > 0}
                    isDisabled={!eligibleIds.length} onChange={toggleAll}>
                    <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
                  </Checkbox>
                </Table.Column>
                <Table.Column id="title" isRowHeader allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('需求')}</SortableColumnHeader>}
                </Table.Column>
                <Table.Column id="priority" allowsSorting width={104} minWidth={92} className={styles.nowrapCell}>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('优先级')}</SortableColumnHeader>}
                </Table.Column>
                <Table.Column id="state" allowsSorting width={116} minWidth={96} className={styles.nowrapCell}>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('状态')}</SortableColumnHeader>}
                </Table.Column>
                <Table.Column id="owner" allowsSorting width={132} minWidth={108} className={styles.nowrapCell}>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('经办人')}</SortableColumnHeader>}
                </Table.Column>
                <Table.Column id="target" allowsSorting width={156} minWidth={132} className={styles.nowrapCell}>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('版本 / 计划日')}</SortableColumnHeader>}
                </Table.Column>
              </Table.Header>
              <Table.Body items={visible}>
                {item => {
                  const ver = versions.get(item.versionId)
                  return (
                    <Table.Row id={item.id} textValue={`${item.key} ${item.title}`}>
                      <Table.Cell className="pe-0">
                        <Checkbox aria-label={`${t('选择')} ${item.key}`} slot="selection" variant="secondary">
                          <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
                        </Checkbox>
                      </Table.Cell>
                      <Table.Cell>
                        <div className={styles.titleCell}>
                          <span className={styles.keyText}>{item.key}</span>
                          <OverflowTip className={styles.titleText}>{item.title}</OverflowTip>
                        </div>
                      </Table.Cell>
                      <Table.Cell className={styles.nowrapCell}><PriorityLabel priority={item.priority} /></Table.Cell>
                      <Table.Cell className={styles.nowrapCell}><StateLabel state={item.state} plain /></Table.Cell>
                      <Table.Cell className={styles.nowrapCell}><Person name={item.assignee} /></Table.Cell>
                      <Table.Cell className={styles.nowrapCell}>
                        <div className={styles.titleCell}>
                          <span className="truncate text-xs text-foreground">{ver?.name.split(' ')[0] || t('未入版')}</span>
                          <span className="text-[11px] text-muted tabular-nums">{item.plannedDate || t('未定日期')}</span>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  )
                }}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
          <Table.Footer className="justify-between gap-2">
            <span className="tabular-nums">{selectedCount < checked.size
              ? t('当前结果已选 {0} 条', selectedCount)
              : t('已选择 {0} 条', checked.size)} · {t('共 {0} 条', data.requirements.length ? rows.length : 0)}</span>
            <div className="flex items-center gap-1.5">
              {sorted.length > visible.length && (
                <Button size="xs" variant="ghost" className="rounded-full" onClick={() => setLimit(prev => prev + 50)}>
                  {t('显示更多需求')}
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                className="rounded-full"
                disabled={!eligibleIds.length}
                onClick={toggleAll}
              >
                {toggleLabel}
              </Button>
            </div>
          </Table.Footer>
        </Table>
      }
      inspector={
        <FloatingInspectorTray
          ariaLabel={t('批量调整预览')}
          fillHeight bodyClassName={styles.batchInspectorBody}
        >
          {inspector}
        </FloatingInspectorTray>
      }
    />
  )
}
