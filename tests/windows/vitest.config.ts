import { defineConfig } from 'vitest/config'

// Mandatory in CI and candidate builds. Keep the independent checks separately runnable.
export default defineConfig({ test: { include: ['tests/windows/*.boundary.ts'], restoreMocks: true } })
