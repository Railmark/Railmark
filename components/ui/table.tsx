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
  TableScrollContainer as HeroTableScrollContainer,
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
import type { ComponentPropsWithRef, JSX, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ScrollArea } from './scroll-area'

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

function TableScrollContainer<E extends keyof JSX.IntrinsicElements = 'div'>({
  className,
  children,
  ...props
}: TableScrollContainerProps<E> & Omit<JSX.IntrinsicElements[E], keyof TableScrollContainerProps<E>>) {
  return (
    <ScrollArea
      bothAxes
      scrollbarSize="thin"
      className={cn('flex max-h-full min-h-0 min-w-0 flex-[0_1_auto] flex-col', typeof className === 'string' ? className : undefined)}
      viewportProps={{ size: 0 }}
      renderViewport={({ size: _s, trackScrolling: _t, orientation: _o, scrollHideDelay: _d, className: vpClass, ...vpProps }) => (
        <HeroTableScrollContainer
          {...(props as Record<string, unknown>)}
          {...(vpProps as Record<string, unknown>)}
          data-scroll-viewport=""
          className={cn(
            typeof className === 'string' ? className : undefined,
            vpClass,
            'h-auto max-h-full w-full min-h-0 min-w-0 flex-[0_1_auto] overflow-auto overscroll-contain',
          )}
        >
          {children}
        </HeroTableScrollContainer>
      )}
    />
  )
}

export const Table = Object.assign(TableRoot, HeroTable, {
  ScrollContainer: TableScrollContainer,
})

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
