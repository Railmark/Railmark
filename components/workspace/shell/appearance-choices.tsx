import { t } from '@/lib/i18n'
import { Check, Palette, Pipette } from 'lucide-react'
import { useId, useState } from 'react'
import { ACCENTS, ACCENT_KEY, CUSTOM_ACCENT_KEY, HEX_COLOR, LAYOUT_KEY, SIDEBAR_LAYOUTS, type SidebarLayout } from '@/lib/appearance-catalog'
import { saveAppearanceOption, useAccent, useCustomAccent, useSidebarLayout } from '@/lib/appearance-options'
import { readableError } from '@/lib/utils'
import { SidebarCover } from '../sidebar/sidebar-cover'
import styles from './appearance.module.scss'

function LayoutPreview({ id }: { id: SidebarLayout }) {
  return (
    <span className={styles.thumbnail} data-layout={id} aria-hidden>
      <span className={styles.miniRail}>
        {id === 'atrium' && <SidebarCover />}
        {id === 'pulse' && <span className={styles.heat}>
          {Array.from({ length: 48 }, (_, n) => <i key={n} style={{ opacity: [0.22, 0.86, 0.45, 0.7, 0.23][(n * 7 + Math.floor(n / 12)) % 5] }} />)}
        </span>}
        <i /><i /><i />
        {id === 'accord' && <span className={styles.miniProgress} />}
        {id === 'atrium' && <span className={styles.miniBranch}><i /><i /></span>}
      </span>
      <span className={styles.miniCanvas}><i /><i /><i /><i /><i /></span>
    </span>
  )
}

function CustomColor({ color, onChange }: { color: string, onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState<string>()
  const [invalid, setInvalid] = useState(false)
  const hint = useId()
  function edit(value: string) {
    setDraft(value)
    setInvalid(false)
    const hex = value.trim().replace(/^#?/, '#').toUpperCase()
    if (HEX_COLOR.test(hex)) {
      onChange(hex)
      setDraft(undefined)
    }
  }
  return (
    <div className={styles.custom}>
      <label className={styles.picker} style={{ backgroundColor: color }}>
        <input type="color" aria-label={t('选择自定义主色')} value={color} onChange={event => edit(event.target.value)} />
      </label>
      <input type="text" aria-label={t('主色 HEX')} value={draft ?? color} spellCheck={false}
        aria-invalid={invalid} aria-describedby={hint} onChange={event => edit(event.target.value)}
        onBlur={() => setInvalid(draft !== undefined)} onFocus={event => event.target.select()}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            event.stopPropagation()
            setDraft(undefined)
            setInvalid(false)
          }
        }} />
      <span id={hint} className={invalid ? 'text-xs text-danger-soft-foreground' : styles.hint} aria-live="polite">
        {invalid ? t('请输入六位 HEX 色值，如 #299C8E。当前颜色已保留。') : t('亮暗模式会自动调整主色明度，保证文字清晰。')}
      </span>
    </div>
  )
}

export function AppearanceChoices({ onError }: { onError: (message: string) => void }) {
  const layout = useSidebarLayout()
  const accent = useAccent()
  const custom = useCustomAccent()
  const group = useId()
  function save(...args: Parameters<typeof saveAppearanceOption>) {
    try {
      saveAppearanceOption(...args)
      onError('')
    } catch (error) {
      onError(t('无法在本机保存外观偏好。{0}', readableError(error)))
    }
  }
  return <>
    <fieldset className={styles.layouts}>
      <legend>{t('侧栏布局')}</legend>
      {SIDEBAR_LAYOUTS.map(item => (
        <label key={item.id} className={styles.choice}>
          <input className="sr-only" type="radio" name={group + 'layout'} value={item.id} checked={layout === item.id}
            aria-label={item.label} onChange={() => save(LAYOUT_KEY, item.id)} />
          <LayoutPreview id={item.id} />
          <span className={styles.title}>
            {item.label}
            {layout === item.id && <span className={styles.checkBadge} aria-hidden><Check size={10} /></span>}
          </span>
          <span className={styles.hint}>{item.description}</span>
        </label>
      ))}
    </fieldset>
    <fieldset className={styles.accents}>
      <legend>{t('主色')} <span className={styles.hint}>{t('切换侧栏或亮暗模式时保留')}</span></legend>
      {[{ id: 'default' as const, label: t('主题默认'), name: t('主题默认'), swatches: [] }, ...ACCENTS,
        { id: 'custom' as const, label: t('自定义'), name: t('自定义主色'), swatches: [] }].map(item => (
        <label key={item.id} className={styles.choice} title={item.name}>
          <input className="sr-only" type="radio" name={group + 'accent'} value={item.id} checked={accent === item.id}
            aria-label={item.label} onChange={() => save(ACCENT_KEY, item.id)} />
          <span className={styles.swatch} aria-hidden>
            {item.id === 'custom' ? <><i style={{ backgroundColor: custom }} /><Pipette size={14} className="ms-1" /></>
              : item.swatches.length ? item.swatches.map(color => <i key={color} style={{ backgroundColor: color }} />) : <Palette size={16} />}
          </span>
          {item.label}
          {accent === item.id && <span className={styles.tick} aria-hidden><Check size={9} /></span>}
        </label>
      ))}
      {accent === 'custom' && <CustomColor color={custom} onChange={hex => save(CUSTOM_ACCENT_KEY, hex)} />}
    </fieldset>
  </>
}
