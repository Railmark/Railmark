import { t } from '../../../lib/i18n'
import type { Handoff, Question } from '../../../lib/planning/types'

type RequestSnapshot = {
  title?: string
  scope?: string
  implementation: string
  acceptance: string
  children: { id: number, title: string, scope?: string, implementation: string, acceptance: string }[]
}

function readSnapshot(json: string): RequestSnapshot | undefined {
  try {
    const parsed = JSON.parse(json)
    if (Array.isArray(parsed?.children)) return parsed
  } catch {
    return
  }
}

function Difference({ label, before, after }: { label: string, before?: string, after?: string }) {
  if (before === after) return null
  return (
    <div className="space-y-0.5 text-xs whitespace-pre-wrap wrap-anywhere">
      <p className="font-medium">{label}</p>
      <p className="text-muted">{t('提交时：')}{before || t('未填写')}</p>
      <p>{t('当前：')}{after || t('未填写')}</p>
    </div>
  )
}

export function HandoffDiff({ round, snapshot, stale, historical }: {
  round: Handoff, snapshot: string, stale: boolean, historical?: boolean
}) {
  const before = readSnapshot(round.snapshot)
  const current = readSnapshot(snapshot)
  const children = new Set([...(before?.children ?? []), ...(current?.children ?? [])].map(child => child.id))
  const scope = (item?: { scope?: string }) => item ? item.scope ?? t('旧稿未记录范围') : undefined
  const childText = (source: RequestSnapshot | undefined, id: number) => {
    const child = source?.children.find(c => c.id === id)
    return child && [child.title, child.implementation, child.acceptance].filter(Boolean).join(' · ')
  }
  return (
    <div role={stale ? 'alert' : undefined}
      className={`space-y-2 border-s-2 ps-3 ${stale ? 'border-warning' : 'border-separator'}`}>
      <p className="text-sm font-medium">{historical
        ? t('签署依据已变更，以下结论仅适用于原稿。')
        : stale
        ? t('标题、拆分、交付范围或验收条件已变更，请研发核对后重新提交。')
        : t('与第 {0} 版相比的变化', round.revision)}</p>
      <Difference label={t('需求标题')} before={before?.title ?? t('旧稿未记录标题')} after={current?.title} />
      <Difference label={t('实现逻辑')} before={before?.implementation} after={current?.implementation} />
      <Difference label={t('交付范围')} before={scope(before)} after={scope(current)} />
      <Difference label={t('验收条件')} before={before?.acceptance} after={current?.acceptance} />
      {[...children].map(id => (
        <div key={id} className="space-y-1 empty:hidden">
          <Difference label={t('子任务 #') + id} before={childText(before, id)} after={childText(current, id)} />
          <Difference label={t('子任务 #') + id + t(' 交付范围')}
            before={scope(before?.children.find(c => c.id === id))} after={scope(current?.children.find(c => c.id === id))} />
        </div>
      ))}
    </div>
  )
}

export function QuestionDiff({ before, after }: { before?: Question, after: Question }) {
  if (!before) return null
  return (
    <>
      <Difference label={t('问题')} before={before.question} after={after.question} />
      <Difference label={t('研发建议')} before={before.suggestion} after={after.suggestion} />
      <Difference label={t('影响范围')} before={before.impact} after={after.impact} />
      <Difference label={t('确认要求')} before={before.required ? t('必答') : t('选答')} after={after.required ? t('必答') : t('选答')} />
    </>
  )
}
