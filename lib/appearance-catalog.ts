import { t } from './i18n'
export const LAYOUT_KEY = 'railmark.sidebar-layout.v1'
export const ACCENT_KEY = 'railmark.accent.v1'
export const CUSTOM_ACCENT_KEY = 'railmark.custom-accent.v1'
export const APP_ICON_KEY = 'railmark.app-icon.v1'
export const DEFAULT_CUSTOM_ACCENT = '#6874D8'
export const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const SIDEBAR_LAYOUTS = [
  { id: 'pulse', get label() { return t('研发动态') }, get description() { return t('近七天主需求最后更新时间') } },
  { id: 'accord', get label() { return t('进度速览') }, get description() { return t('版本进度与项目快捷入口') } },
  { id: 'atrium', get label() { return t('项目层级') }, get description() { return t('空间封面与树形导航') } },
] as const

export const ACCENTS = [
  { id: 'violet', get label() { return t('暮紫') }, name: 'Violet Dusk', swatches: ['#502d55', '#935073', '#f6dbc0', '#f8f4e9'] },
  { id: 'blush', get label() { return t('绯霞') }, name: 'Blush', swatches: ['#9d1242', '#c74459', '#ff7c4f', '#ffd08e'] },
  { id: 'luigi', get label() { return t('青柠') }, name: 'Luigi', swatches: ['#ffe3b3', '#c2dd6c', '#79ce67', '#30b155'] },
  { id: 'marple', get label() { return t('枫红') }, name: 'Marple', swatches: ['#ca2851', '#ff6766', '#ffb173', '#ffe3b3'] },
  { id: 'cove', get label() { return t('海湾') }, name: 'Cove', swatches: ['#006bbb', '#30a0e0', '#ffc973', '#ffe3b3'] },
  { id: 'jade', get label() { return t('松石') }, name: 'Jade', swatches: ['#165d58', '#299c8e', '#83d4be', '#e2f1da'] },
] as const

export const APP_ICONS = [
  { id: 'dark', get label() { return t('暗色图标') }, get description() { return t('曜石深底，默认图标') } },
  { id: 'light', get label() { return t('亮色图标') }, get description() { return t('柔白浅底，清爽醒目') } },
  { id: 'system', get label() { return t('跟随外观') }, get description() { return t('随浅色或深色主题自动切换') } },
] as const

export type SidebarLayout = typeof SIDEBAR_LAYOUTS[number]['id']
export type AccentId = typeof ACCENTS[number]['id'] | 'default' | 'custom'
export type AppIconMode = typeof APP_ICONS[number]['id']
export type ResolvedAppIcon = 'dark' | 'light'
