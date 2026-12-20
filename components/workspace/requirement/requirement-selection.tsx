import { t } from '../../../lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import type { Requirement } from '../../../lib/mygo'

export interface Selection {
  ids: ReadonlySet<number>
  toggle: (id: number, checked: boolean) => void
}

export function RequirementSelection({ item, selection }: { item: Requirement, selection: Selection }) {
  return (
    <Checkbox aria-label={t('选择 {0}', item.key)} isSelected={selection.ids.has(item.id)}
      onChange={checked => selection.toggle(item.id, checked)}>
      <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
    </Checkbox>
  )
}
