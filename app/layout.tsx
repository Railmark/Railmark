import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@fontsource-variable/geist'
import '@fontsource/ibm-plex-mono/400.css'
import './globals.css'
import '../styles/workspace.scss'
import { ThemeSync } from '../components/ui/theme-sync'

export const metadata: Metadata = { title: 'Railmark' }
export const viewport: Viewport = { colorScheme: 'light dark' }

const themeBootstrapScript = `(() => {
  const root = document.documentElement;
  const prefersDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  let isDark = prefersDark;
  let lightId = 'linear-light';
  let darkId = 'linear-dark';
  try {
    const mode = localStorage.getItem('railmark.appearance.v1');
    isDark = mode === 'dark' || (mode !== 'light' && prefersDark);
    const raw = localStorage.getItem('railmark.theme-collection.v1');
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.lightThemeId === 'linear-light') lightId = parsed.lightThemeId;
    if (parsed && parsed.darkThemeId === 'linear-dark') darkId = parsed.darkThemeId;
  } catch {}
  root.dataset.theme = isDark ? 'dark' : 'light';
  root.dataset.palette = isDark ? darkId : lightId;
  root.classList.toggle('dark', isDark);
  root.classList.toggle('light', !isDark);
})();`

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body><ThemeSync>{children}</ThemeSync></body>
    </html>
  )
}
