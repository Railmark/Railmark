'use client'

import {
  Table as HeroTable,
  TableBody,
  TableCell,
  TableCollection,
  TableColumn,
  TableColumnResizer,
  TableContent,
  TableFooter,
  TableHeader,
  TableLoadMoreContent,
  TableLoadMoreItem,
  TableResizableContainer,
  TableRoot,
  TableRow,
  TableScrollContainer,
  TableSortableColumnHeader,
  type TableBodyProps,
  type TableCellProps,
  type TableColumnProps,
  type TableColumnResizerProps,
  type TableContentProps,
  type TableFooterProps,
  type TableHeaderProps,
  type TableLoadMoreContentProps,
  type TableLoadMoreItemProps,
  type TableProps,
  type TableResizableContainerProps,
  type TableRootProps,
  type TableRowProps,
  type TableScrollContainerProps,
  type TableSortDirection,
  type TableSortableColumnHeaderProps,
} from '@heroui/react/table'
import { ArrowUpDown, ChevronUp } from 'lucide-react'
import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface SortableColumnHeaderProps extends Omit<ComponentPropsWithRef<'span'>, 'children'> {
  children?: ReactNode
  sortDirection?: TableSortDirection
  showIndicator?: boolean
  indicator?: ReactNode
}

export function SortableColumnHeader({
  children,
  className,
  sortDirection,
  showIndicator = true,
  indicator,
  ref,
  ...props
}: SortableColumnHeaderProps) {
  return (
    <span ref={ref} className={cn('table__sortable-column-header', className)} {...props}>
      <span className="min-w-0 truncate">{children}</span>
      {showIndicator && (
        indicator ? (
          <span
            aria-hidden="true"
            className="table__sortable-column-indicator"
            data-direction={sortDirection}
          >
            {indicator}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              'table__sortable-column-indicator',
              !sortDirection && 'opacity-45',
            )}
            data-direction={sortDirection}
          >
            {sortDirection
              ? <ChevronUp className="size-3.5" strokeWidth={2} />
              : <ArrowUpDown className="size-3" strokeWidth={1.75} />}
          </span>
        )
      )}
    </span>
  )
}

export const Table = HeroTable

export {
  TableBody,
  TableCell,
  TableCollection,
  TableColumn,
  TableColumnResizer,
  TableContent,
  TableFooter,
  TableHeader,
  TableLoadMoreContent,
  TableLoadMoreItem,
  TableResizableContainer,
  TableRoot,
  TableRow,
  TableScrollContainer,
  TableSortableColumnHeader,
}

export type {
  TableBodyProps,
  TableCellProps,
  TableColumnProps,
  TableColumnResizerProps,
  TableContentProps,
  TableFooterProps,
  TableHeaderProps,
  TableLoadMoreContentProps,
  TableLoadMoreItemProps,
  TableProps,
  TableResizableContainerProps,
  TableRootProps,
  TableRowProps,
  TableScrollContainerProps,
  TableSortDirection,
  TableSortableColumnHeaderProps,
}
