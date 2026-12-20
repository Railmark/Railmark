export const LAYOUT_KEY = 'railmark.sidebar-layout.v1'
export const ACCENT_KEY = 'railmark.accent.v1'
export const CUSTOM_ACCENT_KEY = 'railmark.custom-accent.v1'
export const DEFAULT_CUSTOM_ACCENT = '#6874D8'
export const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const SIDEBAR_LAYOUTS = [
  { id: 'pulse', label: '研发动态', description: '近七天主需求最后更新时间' },
  { id: 'accord', label: '进度速览', description: '版本进度与项目快捷入口' },
  { id: 'atrium', label: '项目层级', description: '空间封面与树形导航' },
] as const

export const ACCENTS = [
  { id: 'violet', label: '暮紫', name: 'Violet Dusk', swatches: ['#502d55', '#935073', '#f6dbc0', '#f8f4e9'] },
  { id: 'blush', label: '绯霞', name: 'Blush', swatches: ['#9d1242', '#c74459', '#ff7c4f', '#ffd08e'] },
  { id: 'luigi', label: '青柠', name: 'Luigi', swatches: ['#ffe3b3', '#c2dd6c', '#79ce67', '#30b155'] },
  { id: 'marple', label: '枫红', name: 'Marple', swatches: ['#ca2851', '#ff6766', '#ffb173', '#ffe3b3'] },
  { id: 'cove', label: '海湾', name: 'Cove', swatches: ['#006bbb', '#30a0e0', '#ffc973', '#ffe3b3'] },
  { id: 'jade', label: '松石', name: 'Jade', swatches: ['#165d58', '#299c8e', '#83d4be', '#e2f1da'] },
] as const

export type SidebarLayout = typeof SIDEBAR_LAYOUTS[number]['id']
export type AccentId = typeof ACCENTS[number]['id'] | 'default' | 'custom'
