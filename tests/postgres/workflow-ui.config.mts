import { defineConfig } from 'vitest/config'
import base from '../../vitest.config'

const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL!
if (!endpoint?.startsWith('http://127.0.0.1:') || !process.env.RAILMARK_UI_TOKENS) throw Error('Run workflow-integration.mjs with the isolated PGlite dependency directory')
const browser = base.test!.projects![1] as { test: { browser: object } }
export default defineConfig({
  ...base,
  define: { ...base.define, __WORKFLOW_TOKENS__: process.env.RAILMARK_UI_TOKENS },
  test: { name:'workflow-integration', include:['tests/postgres/workflow-ui.integration.tsx'], setupFiles:['tests/browser/setup.ts'],
    testTimeout:45000, expect:{poll:{timeout:8000}}, browser:{...browser.test.browser, commands:{
      async workflowRequest(_ctx, path:string, token:string, body?:unknown) {
        if (!/^\/(fixture|native|rest\/v1\/rpc\/[a-z_]+)$/.test(path)) throw Error('invalid integration endpoint')
        const response=await fetch(endpoint+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)})
        const data=await response.json(); if (!response.ok) throw Error(data.message);return data
      },
    }},
  },
})
