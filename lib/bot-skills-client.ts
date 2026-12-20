'use client'

import { t } from './i18n'
import { isDesktopRuntime } from './cloud/runtime'
import type { BotCustomSkill } from './cloud/types'
import { Automation, type RegistrySkillDetail, type RegistrySkillItem } from './mygo-automation'

export interface SkillRegistryAdapter {
  search: (query: string, limit: number) => Promise<RegistrySkillItem[]>
  fetch: (source: string, skillId: string) => Promise<RegistrySkillDetail>
}

let testAdapter: SkillRegistryAdapter | undefined

export function setSkillRegistryAdapterForTest(adapter?: SkillRegistryAdapter): void {
  testAdapter = adapter
}

export function isSkillsRegistryAvailable(): boolean {
  return Boolean(testAdapter) || isDesktopRuntime()
}

export async function searchSkillsRegistryClient(query: string, limit = 12): Promise<RegistrySkillItem[]> {
  const q = query.trim()
  if (!q) return []
  if (testAdapter) return testAdapter.search(q, limit)
  if (!isDesktopRuntime()) {
    throw new Error(t('在线检索 skills.sh 需在 Railmark 桌面端中运行'))
  }
  return Automation.searchSkillsRegistry(q, limit)
}

export async function fetchRegistrySkillClient(source: string, skillId: string): Promise<RegistrySkillDetail> {
  if (testAdapter) return testAdapter.fetch(source, skillId)
  if (!isDesktopRuntime()) {
    throw new Error(t('拉取 skills.sh Skill 需在 Railmark 桌面端中运行'))
  }
  return Automation.fetchRegistrySkill(source, skillId)
}

export function toMountedRegistrySkill(item: RegistrySkillItem, detail: RegistrySkillDetail): BotCustomSkill {
  return {
    id: `reg-${item.source}/${item.skillId}`,
    name: detail.name.trim() || item.name.trim() || item.skillId,
    summary: detail.summary.trim() || `${item.source} · skills.sh`,
    instructions: detail.instructions.trim() || detail.rawMarkdown.trim(),
    source: 'registry',
    repo: item.source,
    skillId: item.skillId,
  }
}

export function findMountedRegistrySkill(
  customSkills: readonly BotCustomSkill[],
  source: string,
  skillId: string,
): BotCustomSkill | undefined {
  return customSkills.find(
    skill => skill.source === 'registry' && skill.repo === source && skill.skillId === skillId,
  )
}

export function formatInstallCount(installs: number): string {
  if (!Number.isFinite(installs) || installs <= 0) return '0'
  if (installs >= 1_000_000) return `${(installs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (installs >= 1_000) return `${(installs / 1_000).toFixed(installs >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k`
  return String(installs)
}
