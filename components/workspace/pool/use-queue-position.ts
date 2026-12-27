import { useReturnScroll } from './use-return-scroll'
import { useLayoutEffect, useRef, type WheelEvent } from 'react'
import { poolFilters, type VersionFilters } from '../version/version-list-state'

export function useQueuePosition(filters: VersionFilters, selected: number, current: number) {
  const ref = useRef<HTMLDivElement>(null)
  useReturnScroll(ref)
  const filtered = (Object.keys(poolFilters) as (keyof VersionFilters)[]).some(key =>
    key !== 'groupBy' && key !== 'viewMode' && key !== 'showAllBoardColumns' && filters[key] !== poolFilters[key])
  const last = useRef({ top: 0, selected })
  const wasFiltered = useRef(filtered)

  useLayoutEffect(() => {
    const viewport = ref.current
    if (!viewport) return
    const restore = wasFiltered.current && !filtered && last.current.selected === selected
    wasFiltered.current = filtered
    if (restore) viewport.scrollTop = last.current.top
    else if (selected) viewport.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
    if (!filtered) last.current = { top: viewport.scrollTop, selected }
  }, [selected, current, filtered])

  function onScroll() {
    if (!filtered && ref.current) last.current.top = ref.current.scrollTop
  }

  // The overlay thumb is a sibling of the viewport. Route wheel input over its hit area too.
  function onWheel(event: WheelEvent<HTMLDivElement>) {
    const viewport = ref.current
    if (!viewport || event.ctrlKey || !(event.target as Element).closest('[data-slot="scroll-area-thumb"]')) return
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1
    viewport.scrollTop += event.deltaY * unit
  }

  return { ref, onScroll, onWheel }
}
