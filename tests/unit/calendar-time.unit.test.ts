import { expect, test } from 'vitest'
import { formatCalendarHeading, MINI_WEEKDAYS_MON_FIRST } from '@/lib/calendar-time'

test('日历按应用语言显示月、周、日和迷你日历的星期，不受主机语言影响', () => {
  const week = (w: number) => `W${w}`
  const date = '2026-12-15'
  expect(formatCalendarHeading('month', date, week, 'en-US').primary).toBe('December 2026')
  expect(formatCalendarHeading('month', date, week, 'zh-CN').primary).toBe('2026年12月')
  expect(formatCalendarHeading('day', date, week, 'en-US')).toEqual({ primary: 'December 15, 2026', secondary: 'Tue' })
  expect(formatCalendarHeading('day', date, week, 'zh-CN')).toEqual({ primary: '2026年12月15日', secondary: '周二' })
  expect(formatCalendarHeading('week', date, week, 'en-US')).toEqual({ primary: expect.stringMatching(/^Dec 14\s*–\s*20$/), secondary: 'W51' })
  expect(formatCalendarHeading('week', date, week, 'zh-CN').primary).toBe('12月14日 – 20日')
  expect(MINI_WEEKDAYS_MON_FIRST['en-US'].join(' ')).toBe('Mo Tu We Th Fr Sa Su')
  expect(MINI_WEEKDAYS_MON_FIRST['zh-CN'].join('')).toBe('一二三四五六日')
})

test('跨年周保留两侧月份和 ISO 周号', () => {
  const week = (w: number) => `W${w}`
  expect(formatCalendarHeading('week', '2027-01-01', week, 'en-US')).toEqual({
    primary: expect.stringMatching(/Dec 28.*Jan 3/), secondary: 'W53',
  })
  expect(formatCalendarHeading('week', '2027-01-01', week, 'zh-CN').primary).toBe('12月28日 – 1月3日')
})
