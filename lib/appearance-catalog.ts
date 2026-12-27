import { t } from './i18n'
export const ACCENT_KEY = 'railmark.accent.v1'
export const CUSTOM_ACCENT_KEY = 'railmark.custom-accent.v1'
export const APP_ICON_KEY = 'railmark.app-icon.v1'
export const DEFAULT_CUSTOM_ACCENT = '#6874D8'
export const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const ACCENTS = [
  { id: 'indigo', get label() { return t('靛青') }, name: 'Indigo', swatches: ['#3730a3', '#5865d6', '#9ea8ff', '#e0e7ff'] },
  { id: 'cobalt', get label() { return t('钴蓝') }, name: 'Cobalt', swatches: ['#1e3a8a', '#1d5bd6', '#8cb6ff', '#dbeafe'] },
  { id: 'cove', get label() { return t('海湾') }, name: 'Cove', swatches: ['#006bbb', '#30a0e0', '#ffc973', '#ffe3b3'] },
  { id: 'jade', get label() { return t('松石') }, name: 'Jade', swatches: ['#165d58', '#299c8e', '#83d4be', '#e2f1da'] },
  { id: 'moss', get label() { return t('苍苔') }, name: 'Moss', swatches: ['#234730', '#366345', '#9bd4ab', '#dcfce7'] },
  { id: 'luigi', get label() { return t('青柠') }, name: 'Luigi', swatches: ['#ffe3b3', '#c2dd6c', '#79ce67', '#30b155'] },
  { id: 'amber', get label() { return t('琥珀') }, name: 'Amber', swatches: ['#78350f', '#b45309', '#f4be68', '#fef3c7'] },
  { id: 'marple', get label() { return t('枫红') }, name: 'Marple', swatches: ['#ca2851', '#ff6766', '#ffb173', '#ffe3b3'] },
  { id: 'blush', get label() { return t('绯霞') }, name: 'Blush', swatches: ['#9d1242', '#c74459', '#ff7c4f', '#ffd08e'] },
  { id: 'violet', get label() { return t('暮紫') }, name: 'Violet Dusk', swatches: ['#502d55', '#935073', '#f6dbc0', '#f8f4e9'] },
  { id: 'graphite', get label() { return t('石墨') }, name: 'Graphite', swatches: ['#18181b', '#3f3f46', '#a1a1aa', '#f4f4f5'] },
] as const

export const APP_ICONS = [
  { id: 'dark', get label() { return t('暗色图标') }, get description() { return t('曜石深底，默认图标') } },
  { id: 'light', get label() { return t('亮色图标') }, get description() { return t('柔白浅底，清爽醒目') } },
  { id: 'system', get label() { return t('跟随外观') }, get description() { return t('随浅色或深色主题自动切换') } },
] as const

export type AccentId = typeof ACCENTS[number]['id'] | 'default' | 'custom'
export type AppIconMode = typeof APP_ICONS[number]['id']
export type ResolvedAppIcon = 'dark' | 'light'
