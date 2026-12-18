import { expect, test } from 'vitest'
import { resolveDate, timeScale } from '../../components/workspace/pool/planning'
import { makeVersion } from '../browser/dashboard-fixture'

const target = makeVersion({ id: 1, name: '跨年支付', startDate: '2026-12-28', releaseDate: '2027-01-05' })

test('跨年、同日和空时间轴均产生有限坐标，刻度留出长日期的间隔', () => {
  const scale = timeScale([target], ['2026-12-31', '2027-01-01', '2027-01-01'], 310)
  expect(scale.position('2027-01-01')).toBe(50)
  expect(scale.label('2027-01-01')).toBe('27/01/01')
  expect(scale.points).toHaveLength(2)
  expect(scale.ticks).toEqual(['2026-12-28', '2026-12-31', '2027-01-05'])
  expect(timeScale([], [], 0).ticks).toEqual([])
  expect(timeScale([], ['2026-11-01'], 150).position('2026-11-01')).toBe(50)
})

test('日期只在越界时调整，缺一端时仅使用实际存在的那一端', () => {
  expect(resolveDate('2026-12-25', target, 'clamp')).toBe('2026-12-28')
  expect(resolveDate('2027-01-07', target, 'clamp')).toBe('2027-01-05')
  expect(resolveDate('2027-01-07', target, 'clear')).toBe('')
  expect(resolveDate('2027-01-07', target, 'keep')).toBe('2027-01-07')
  expect(resolveDate('2027-01-05', target, 'clear')).toBe('2027-01-05')
  expect(resolveDate('2027-01-07', { ...target, releaseDate: '' }, 'clamp')).toBe('2027-01-07')
  expect(resolveDate('', target, 'clamp')).toBe('')
})
