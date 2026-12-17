import { defineConfig } from 'vitest/config'

// Run independently on both integration branches until L/M land.
export default defineConfig({ test: { include: ['tests/windows/*.boundary.ts'], restoreMocks: true } })
