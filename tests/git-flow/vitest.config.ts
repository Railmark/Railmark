import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/git-flow/*.integration.ts'] } })
