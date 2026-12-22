import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@fontsource-variable/geist'
import '@fontsource/ibm-plex-mono/400.css'
import './globals.css'
import '../styles/workspace.scss'
import { DesktopProfiles } from '../components/workspace/shell/desktop-profiles'
import { ACCENTS, ACCENT_KEY, APP_ICON_KEY, CUSTOM_ACCENT_KEY, DEFAULT_CUSTOM_ACCENT, HEX_COLOR } from '../lib/appearance-catalog'
import { ThemeSync } from '../components/ui/theme-sync'
import { DEFAULT_LOCALE } from '../lib/i18n'
import { DEFAULT_DARK_THEME_ID, DEFAULT_LIGHT_THEME_ID, getThemesByPolarity } from '../lib/themes'

export const metadata: Metadata = { title: 'Railmark' }
export const viewport: Viewport = { colorScheme: 'light dark' }

const lightThemeIds = JSON.stringify(getThemesByPolarity('light').map(theme => theme.id))
const darkThemeIds = JSON.stringify(getThemesByPolarity('dark').map(theme => theme.id))

const themeBootstrapScript = `(() => {
  const root = document.documentElement;
  const prefersDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  const lightIds = ${lightThemeIds};
  const darkIds = ${darkThemeIds};
  let isDark = prefersDark;
  let appIcon = 'dark';
  let lightId = ${JSON.stringify(DEFAULT_LIGHT_THEME_ID)};
  let darkId = ${JSON.stringify(DEFAULT_DARK_THEME_ID)};
  try {
    const savedIcon = localStorage.getItem(${JSON.stringify(APP_ICON_KEY)});
    if (savedIcon === 'light' || savedIcon === 'system' || savedIcon === 'dark') appIcon = savedIcon;
    const accent = localStorage.getItem(${JSON.stringify(ACCENT_KEY)});
    if (accent === 'custom') {
      const color = localStorage.getItem(${JSON.stringify(CUSTOM_ACCENT_KEY)});
      root.style.setProperty('--custom-accent', ${HEX_COLOR}.test(color) ? color : ${JSON.stringify(DEFAULT_CUSTOM_ACCENT)});
      root.dataset.accent = accent;
    }
    if (${JSON.stringify(ACCENTS.map(option => option.id))}.includes(accent)) root.dataset.accent = accent;
    const mode = localStorage.getItem('railmark.appearance.v1');
    isDark = mode === 'dark' || (mode !== 'light' && prefersDark);
    const raw = localStorage.getItem('railmark.theme-collection.v1');
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && lightIds.includes(parsed.lightThemeId)) lightId = parsed.lightThemeId;
    if (parsed && darkIds.includes(parsed.darkThemeId)) darkId = parsed.darkThemeId;
  } catch {}
  root.dataset.theme = isDark ? 'dark' : 'light';
  root.dataset.appIcon = appIcon === 'light' || (appIcon === 'system' && !isDark) ? 'light' : 'dark';
  root.dataset.palette = isDark ? darkId : lightId;
  root.classList.toggle('dark', isDark);
  root.classList.toggle('light', !isDark);
})();`

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={DEFAULT_LOCALE} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body><DesktopProfiles><ThemeSync>{children}</ThemeSync></DesktopProfiles></body>
    </html>
  )
}
