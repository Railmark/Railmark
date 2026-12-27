import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { formats, maxTextSize } from '@/lib/collab/attachment'

it('keeps the cloud upload allowlist and text limit aligned with local previews', () => {
  const sql = readFileSync('supabase/migrations/202612270052_collab_file_formats.sql', 'utf8')
  const list = sql.match(/supported_formats constant text\[\] := array\[([^\]]+)\]/)?.[1]
  const cloudFormats = list?.match(/\w+/g)
  expect(cloudFormats?.sort()).toEqual([...formats].sort())
  expect(sql).toContain(`length(content_text)>${maxTextSize}`)
})
