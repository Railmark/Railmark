import type { CapabilityProvider } from '@/lib/capabilities/client'
import { capabilityIds, capabilityLabel } from '@/lib/capabilities/policy'
import { t, type Message } from '@/lib/i18n'

export const environments: Record<string, Message> = {
  test: '测试环境', development: '开发环境', staging: '预发布环境', production: '生产环境',
}

const providers: Record<string, string> = {
  ego: 'Ego Lite', playwright: 'Playwright', 'cua-driver': 'Cua Driver', sqlite: 'SQLite', mysql: 'MySQL', postgres: 'PostgreSQL',
}

export function providerName(id: string) {
  return Object.hasOwn(providers, id) ? providers[id] : id
}

export function capabilityName(key: string) {
  const id = capabilityIds.find(item => key === item)
  return id ? capabilityLabel(id) : key
}

export function bindingOptions(detections: CapabilityProvider[]) {
  return detections.filter(item => item.available && Object.hasOwn(providers, item.id)).flatMap(item =>
    capabilityIds.filter(name => item.capabilities.includes(name)).map(name => ({
      label: providerName(item.id) + ' · ' + capabilityName(name),
      value: item.id + '/' + name, provider: item.id, capability: name,
    })))
}

export function statusName(value: string) {
  const status: Record<string, Message> = {
    ok: '已完成', empty: '未查到记录', denied: '已拒绝', unavailable: '不可用', failed: '执行失败',
    unknown: '结果待核实', canceled: '已取消',
  }
  return Object.hasOwn(status, value) ? t(status[value]) : value
}
