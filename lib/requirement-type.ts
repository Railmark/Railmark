import { REQUIREMENT_CATEGORIES, requirementCategoryLabel } from './constants'

export type RequirementType = Exclude<typeof REQUIREMENT_CATEGORIES[number]['value'], 'uncategorized'>
export const creationTypes = REQUIREMENT_CATEGORIES.filter(item => item.value !== 'uncategorized')

export function requirementType(item: { category: string }) {
  return creationTypes.find(type => type.value === item.category)?.value ?? 'uncategorized'
}

export const requirementTypeLabel = requirementCategoryLabel
