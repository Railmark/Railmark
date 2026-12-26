'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { useState } from 'react'
import { BUSINESS_LINE_TONES, hashDirectionTone, normalizeDirectionName, type BusinessLineToneId } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'

interface Preview {
  name: string
  description: string
  tone: BusinessLineToneId
}

function readDirectory() {
  try {
    const raw = localStorage.getItem('railmark.business-lines.v1')
    const entries: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(entries)) throw new Error()
    const lines: Preview[] = []
    for (const row of entries) {
      if (!row || typeof row.name !== 'string' || !row.name.trim()) continue
      lines.push({
        name: row.name,
        description: typeof row.description === 'string' ? row.description : '',
        tone: typeof row.tone === 'string' && Object.hasOwn(BUSINESS_LINE_TONES, row.tone) ? row.tone : hashDirectionTone(row.name),
      })
    }
    return { lines, error: entries.length > lines.length ? t('旧目录有缺少名称的记录，原数据已保留。') : '' }
  } catch {
    return { lines: [], error: t('无法读取本机旧目录，原数据未修改。') }
  }
}

export function LegacyDirectory({ existing, onFill }: { existing: Set<string>, onFill: (line: Preview) => void }) {
  const [source] = useState(readDirectory)
  const [open, setOpen] = useState(false)
  const name = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.name)
  if (!source.lines.length && !source.error) return null
  return (
    <div className="space-y-1 text-xs">
      <Button type="button" variant="secondary" size="xs" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('收起旧目录') : t('核对旧目录')}
      </Button>
      {open && (
        <>
          <p className="text-muted wrap-anywhere">{t('旧目录没有团队标识。请核对归属，点击创建后才会写入「{0}」。', name)}</p>
          <ErrorLine message={source.error} />
          <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-36' }}>
            <ul className="divide-y divide-separator">
              {source.lines.map((line, index) => (
                <li className="flex min-w-0 items-center gap-2 py-1" key={index}>
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <span>{line.name}</span>
                    {existing.has(normalizeDirectionName(line.name)) && <span className="ms-2 text-muted">{t('同名，需改名')}</span>}
                    {line.description && <p className="text-muted">{line.description}</p>}
                  </div>
                  <Button aria-label={t('填入{0}', line.name)} type="button" variant="outline" size="xs" onClick={() => {
                    onFill(line)
                    setOpen(false)
                  }}>{t('填入')}</Button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </>
      )}
    </div>
  )
}
