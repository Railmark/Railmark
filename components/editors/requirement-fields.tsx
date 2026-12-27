import { t, appLocale } from '@/lib/i18n'
import type { ReactNode } from 'react'
import { normalizeDirectionName, useBusinessLines } from '@/lib/business-lines'
import { creationTypes } from '@/lib/requirement-type'
import { REQUIREMENT_CATEGORIES, REQUIREMENT_STATES, suggestedBusinessLines } from '@/lib/constants'
import type { Requirement, Version } from '@/lib/mygo'
import { FieldGroup } from '../ui/field'
import { Field, StateSelect } from '../ui/form-parts'
import { Input } from '../ui/input'
import { OptionSelect } from '../ui/option-select'
import { DirectionBadge } from '../workspace/shared/direction-badge'
import { RequirementPeople } from './requirement-people'
import type { RequirementFieldsDraft } from './use-requirement-draft'

export function RequirementFields({ draft, versions, requirements, onChange, children, hideTitle }: {
  draft: RequirementFieldsDraft
  versions: Version[]
  requirements: Requirement[]
  onChange: (changes: Partial<RequirementFieldsDraft>) => void
  children?: ReactNode
  hideTitle?: boolean
}) {
  const category = draft.category || 'uncategorized'
  const catalog = useBusinessLines(state => state.catalog)
  const archived = new Set(catalog.filter(line => line.archivedAt).map(line => line.name))
  const existing = requirements
    .filter(item => !item.category || item.category === draft.category)
    .map(item => normalizeDirectionName(item.direction))
  const directions = [...new Set([...catalog.map(c => c.name), ...existing].filter(name => name && !archived.has(name)))].sort((a, b) => a.localeCompare(b, appLocale))
  const quickDirections = [...new Set([...directions, ...suggestedBusinessLines()])].filter(name => !archived.has(name)).slice(0, 6)
  const directionLabel = category === 'technical' ? t('技术线 / 方向') : t('业务线 / 方向')

  function changeDirection(direction: string) {
    const line = catalog.find(item => item.name === normalizeDirectionName(direction))
    onChange({ direction, businessLineId: line?.id ?? 0 })
  }

  return (
    <FieldGroup className="gap-3">
      <div className="grid min-w-0 items-end gap-3 @min-[24rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {!hideTitle && <Field id="request-title" label={t('需求标题')} required>
          <Input id="request-title" required placeholder={t('例如 订单详情增加异常原因')} value={draft.title}
            onChange={event => onChange({ title: event.target.value })} />
        </Field>}
        <Field id="request-category" label={t('需求类型')}>
          <OptionSelect id="request-category" className="w-full" value={category}
            options={draft.id && !draft.category ? REQUIREMENT_CATEGORIES : creationTypes}
            onChange={value => onChange({ category: value === 'uncategorized' ? '' : value })} />
        </Field>
      </div>
      {children}
      <div className="grid grid-cols-1 gap-3 @min-[17rem]:grid-cols-2 @min-[27rem]:grid-cols-3">
        <Field id="request-version" label={t('所属版本')}>
          <OptionSelect id="request-version" className="w-full" value={String(draft.versionId)}
            disabled={!!draft.parentId}
            options={[{ value: '0', label: t('待排期') }, ...versions.filter(v => v.state === 'open' || v.id === draft.versionId)
              .map(version => ({ value: String(version.id), label: version.name }))]}
            onChange={value => onChange({ versionId: Number(value) })} />
        </Field>
        <Field id="request-state" label={t('需求状态')}>
          <StateSelect id="request-state" value={draft.state} states={REQUIREMENT_STATES} onChange={state => onChange({ state })} />
        </Field>
        <div className="col-span-full min-w-0 @min-[27rem]:col-span-1">
          <Field id="request-direction" label={directionLabel} required={!draft.id}>
            <Input id="request-direction" list="direction-options" disabled={!!draft.parentId} value={draft.direction}
              placeholder={category === 'technical' ? t('例如 工程效率') : t('例如 支付结算')}
              onChange={event => changeDirection(event.target.value)} />
            <datalist id="direction-options">{directions.map(direction => <option value={direction} key={direction} />)}</datalist>
          </Field>
        </div>
      </div>
      {!draft.parentId && quickDirections.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label={t('快捷选择业务线')}>
          <span className="text-[11px] text-muted">{t('业务线：')}</span>
          {quickDirections.map(item => (
            <DirectionBadge
              key={item}
              direction={item}
              active={normalizeDirectionName(draft.direction) === item}
              onClick={() => changeDirection(normalizeDirectionName(draft.direction) === item ? '' : item)}
            />
          ))}
        </div>
      )}
      {draft.parentId > 0 && <p className="text-xs text-muted">{t('如需调整版本或业务线，请编辑主需求。')}</p>}
      <RequirementPeople draft={draft} onChange={onChange} />
    </FieldGroup>
  )
}
