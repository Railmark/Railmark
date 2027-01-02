import onboardingEnglish from './onboarding.en.json'
import kickoffEnglish from './kickoff.en.json'
import zeroConfigEnglish from './zero-config.en.json'
import inboxEnglish from './inbox.en.json'
import poolPlanningEnglish from './pool-planning.en.json'
import capabilitySettingsEnglish from './capability-settings.en.json'
import capabilityComparisonEnglish from './capability-comparison.en.json'
import capabilityBotEnglish from './capability-bot.en.json'
import { createInstance } from 'i18next'
import dispatchEnglish from './dispatch.en.json'
import threadEnglish from './discussion-v2.en.json'
import backlogEnglish from './backlog.en.json'
import baseEnglish from './en.json'
import singular from './en-plurals.json'
import workflowEnglish from './workflow.en.json'
import archiveEnglish from './workflow-archives.en.json'
import archetypeFoundationEnglish from './archetype-foundation.en.json'
import archetypePoolEnglish from './archetype-pool.en.json'
import archetypeProjectsEnglish from './archetype-projects.en.json'
import archetypeTeamEnglish from './archetype-team.en.json'

import queueEnglish from './queue.en.json'
import deliveryEnglish from './collab-delivery.en.json'
import executionEnglish from './execution.en.json'
import suggestionEnglish from './consult-suggestions.en.json'
import roomSettingsEnglish from './room-settings.en.json'
import questionsEnglish from './questions.en.json'
import recordsEnglish from './records.en.json'
import collabEnglish from './collab.en.json'
import detailEnglish from './requirement-detail.en.json'
import canvasEnglish from './canvas.en.json'

const english = {
  ...onboardingEnglish,
  ...kickoffEnglish,
  ...zeroConfigEnglish,
  ...inboxEnglish,
  ...poolPlanningEnglish, ...backlogEnglish,
  ...dispatchEnglish, ...threadEnglish,
  ...deliveryEnglish,
  ...suggestionEnglish,
  ...executionEnglish,
  ...roomSettingsEnglish,
  ...queueEnglish, ...questionsEnglish, ...recordsEnglish,
  ...collabEnglish,
  ...canvasEnglish,
  ...detailEnglish,
  ...baseEnglish,
  ...workflowEnglish,
  ...archiveEnglish,
  ...archetypeFoundationEnglish,
  ...archetypePoolEnglish,
  ...archetypeProjectsEnglish,
  ...archetypeTeamEnglish,
  ...capabilitySettingsEnglish,
  ...capabilityComparisonEnglish,
  ...capabilityBotEnglish,
}

export type AppLocale = 'zh-CN' | 'en-US'
export type LanguagePreference = 'system' | AppLocale
export type Message = keyof typeof english

export const DEFAULT_LOCALE: AppLocale = 'en-US'
export const LANGUAGE_STORAGE_KEY = 'railmark.language.v1'

export function resolveLocale(preferences: readonly string[], desktop?: string): AppLocale {
  const primary = (desktop?.trim() || preferences[0] || '').trim()
  return /^zh(?:[-_]|$)/i.test(primary) ? 'zh-CN' : DEFAULT_LOCALE
}

export function readWebLanguagePreference(): LanguagePreference {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (saved === 'zh-CN' || saved === 'en-US') return saved
  } catch {}
  return 'system'
}

export function browserLocale(preference: LanguagePreference): AppLocale {
  if (preference !== 'system') return preference
  return resolveLocale(navigator.languages?.length ? navigator.languages : [navigator.language])
}

function startupLocale(): AppLocale {
  // Standalone domain code uses source messages; the exported shell renders with DEFAULT_LOCALE.
  if (typeof window === 'undefined') return 'zh-CN'
  const desktop = window.mygo?.locale
  return desktop ? resolveLocale([], desktop) : browserLocale(readWebLanguagePreference())
}

export let appLocale = startupLocale()

const translations = createInstance()
void translations.init({
  initAsync: false,
  lng: appLocale,
  supportedLngs: ['zh-CN', 'en-US'],
  fallbackLng: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { prefix: '{', suffix: '}', escapeValue: false, skipOnVariables: true },
  resources: {
    'zh-CN': { translation: Object.fromEntries(Object.keys(english).map(key => [key, key])) },
    'en-US': {
      translation: {
        ...english,
        ...Object.fromEntries(Object.entries(singular).map(([key, value]) => [key + '_one', value])),
      },
    },
  },
})

translations.on('languageChanged', () => { appLocale = translations.language as AppLocale })

export function subscribeToLocale(listener: () => void) {
  translations.on('languageChanged', listener)
  return () => { translations.off('languageChanged', listener) }
}

export function setAppLocale(locale: AppLocale) {
  if (locale !== appLocale) void translations.changeLanguage(locale)
}

export function t(key: Message, ...args: unknown[]): string {
  return translations.t(key, {
    count: typeof args[0] === 'number' ? args[0] : undefined,
    replace: Object.fromEntries(args.map((value, i) => [i, String(value)])),
    nest: false,
    skipInterpolation: args.length === 0,
  })
}

export function textForLocale(locale: AppLocale, key: Message) {
  return translations.t(key, { lng: locale, nest: false, skipInterpolation: true })
}

export function displayError(message: string) {
  if (!Object.hasOwn(english, message) || message.includes('{')) return message
  return t(message as Message)
}
