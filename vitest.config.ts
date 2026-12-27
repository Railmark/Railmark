import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import react from '@vitejs/plugin-react'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browserLaunchOptions = existsSync(chromePath) ? { channel: 'chrome' as const } : {}

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'vitest-browser-react',
      '@heroui/react/field-error',
      '@heroui/react/textfield',
      '@heroui/react/calendar',
      '@heroui/react/combo-box',
      '@internationalized/date',
      '@react-aria/utils',
      'date-fns/locale',
      'motion/react',
      'react-resizable-panels',
      '@heroui/react/avatar',
      '@heroui/react/avatar-group',
      '@heroui/react/breadcrumbs',
      '@heroui/react/button',
      '@heroui/react/card',
      '@heroui/react/checkbox',
      '@heroui/react/chip',
      '@heroui/react/description',
      '@heroui/react/dropdown',
      '@heroui/react/input-group',
      '@heroui/react/list-box',
      '@heroui/react/modal',
      '@heroui/react/popover',
      '@heroui/react/scroll-shadow',
      '@heroui/react/select',
      '@heroui/react/skeleton',
      '@heroui/react/separator',
      '@heroui/react/switch',
      '@heroui/react/tabs',
      '@heroui/react/tooltip',
      '@xyflow/react',
      '@tiptap/core',
      '@tiptap/pm/state',
      '@tiptap/pm/view',
      '@tiptap/react',
      '@tiptap/starter-kit',
    ],
  },
  define: {
    'process.env.NEXT_PUBLIC_SUPABASE_URL': JSON.stringify(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''),
    'process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''),
    'process.env.NODE_ENV': JSON.stringify('test'),
  },
  test: {
    // Keep concurrent Chromium renderers and module transforms within desktop resources.
    maxWorkers: Math.min(3, availableParallelism()),
    clearMocks: true,
    restoreMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          sequence: { groupOrder: 0 },
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          sequence: { groupOrder: 1 },
          include: ['tests/browser/**/*.browser.test.{ts,tsx}'],
          setupFiles: ['./tests/browser/setup.ts'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: browserLaunchOptions, contextOptions: { locale: 'zh-CN' } }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
})
