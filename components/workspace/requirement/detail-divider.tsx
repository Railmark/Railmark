import { useRef, type RefObject } from 'react'
import { t } from '@/lib/i18n'
import styles from './requirement-detail.module.scss'

export function DetailDivider({ frame, left = false, width, resize, max }: {
  frame: RefObject<HTMLElement | null>
  left?: boolean
  width: number
  max: number
  resize: (width?: number) => void
}) {
  const origin = useRef(0)
  const min = left ? 204 : 238
  const sign = left ? 1 : -1
  function update(value: number) {
    resize(Math.round(Math.max(min, Math.min(value, max))))
  }
  return <div role="separator" aria-orientation="vertical" tabIndex={0}
    aria-label={left ? t('调整列表与详情宽度') : t('调整属性栏宽度')}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    className={styles.divider} data-left={left}
    onPointerDown={event => {
      if (event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      origin.current = event.clientX - sign * width
      frame.current?.setAttribute('data-dragging', '')
    }}
    onPointerMove={event => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) update(sign * (event.clientX - origin.current))
    }}
    onLostPointerCapture={() => frame.current?.removeAttribute('data-dragging')}
    onDoubleClick={() => resize()}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft') update(width - sign * 8)
      else if (event.key === 'ArrowRight') update(width + sign * 8)
      else if (event.key === 'Home') update(min)
      else if (event.key === 'End') update(max)
      else return
      event.preventDefault()
    }} />
}
