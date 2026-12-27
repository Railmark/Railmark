'use client'

import { useId } from 'react'
import type { ResolvedAppIcon } from '@/lib/appearance-catalog'
import { cn } from '@/lib/utils'

const OUTER_TRACK = 'M304.5 749V420A146 146 0 0 1 450.5 274H494A146 146 0 0 1 640 420C640 468 621 504 597 526C588.5 534 588.5 544 594.5 554L718.5 749'
const INNER_LOOP = 'M379.5 510.4V420A71 71 0 0 1 450.5 349H492A71.5 71.5 0 0 1 492 492H450.5A146 146 0 0 0 304.5 638'
const INNER_STUB = 'M379.5 749V638A71 71 0 0 1 450.5 567'
const BLUE_SWITCH = 'M481.2 553.5C509 558 532 576 550.8 603.8L622.8 708.6A36.5 36.5 0 1 1 593.2 729.0L521.2 624.2C508 605 496 586 481.8 579.2A33.5 33.5 0 0 0 481.2 553.5Z'

export function RailmarkAppIcon({
  variant = 'dark',
  className,
}: {
  variant?: ResolvedAppIcon
  className?: string
}) {
  const uid = useId()
  const isDark = variant === 'dark'
  const bgId = `${uid}-bg`
  const rimId = `${uid}-rim`

  return (
    <svg
      viewBox="64 64 896 896"
      fill="none"
      aria-hidden="true"
      data-icon-variant={variant}
      className={cn('inline-block shrink-0 select-none', className)}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="76" x2="0" y2="948" gradientUnits="userSpaceOnUse">
          <stop stopColor={isDark ? '#1B1B23' : '#FFFFFF'} />
          <stop offset="1" stopColor={isDark ? '#101016' : '#F2F4FA'} />
        </linearGradient>
        <linearGradient id={rimId} x1="0" y1="76" x2="0" y2="948" gradientUnits="userSpaceOnUse">
          <stop stopColor={isDark ? '#FFFFFF' : '#0F172A'} stopOpacity={isDark ? '0.22' : '0.12'} />
          <stop offset="1" stopColor={isDark ? '#FFFFFF' : '#0F172A'} stopOpacity={isDark ? '0.09' : '0.18'} />
        </linearGradient>
      </defs>
      <rect x="76" y="76" width="872" height="872" rx="200" fill={`url(#${bgId})`} />
      <rect x="82" y="82" width="860" height="860" rx="194" stroke={`url(#${rimId})`} strokeWidth="14" />
      <g transform="translate(512 512) scale(0.94) translate(-512 -514)">
        <g stroke={isDark ? '#F6F5FA' : '#16171F'} strokeWidth="38" strokeLinecap="round" strokeLinejoin="round">
          <path d={OUTER_TRACK} />
          <path d={INNER_LOOP} />
          <path d={INNER_STUB} />
        </g>
        <path d={BLUE_SWITCH} fill={isDark ? '#3C81F8' : '#2563EB'} />
      </g>
    </svg>
  )
}

export function RailmarkDualAppIcon({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('relative inline-block shrink-0 overflow-hidden', !className && 'size-10', className)}>
      <RailmarkAppIcon variant="dark" className="absolute top-0 left-0 size-[74%] drop-shadow-xs" />
      <RailmarkAppIcon variant="light" className="absolute right-0 bottom-0 size-[74%] drop-shadow-xs" />
    </span>
  )
}
