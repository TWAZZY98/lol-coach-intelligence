import { formatDecimal, formatDuration, formatGold, formatInterval, formatMatchDate, formatRate, formatSample, formatStat, parseEvidence, parseTimestamp } from './format'

test('null is "No data" and zero stays zero in every unit', () => {
  for (const format of [formatRate, formatGold, formatDuration, formatDecimal]) expect(format(null)).toBe('No data')
  expect([formatRate(0), formatGold(0), formatDuration(0), formatDecimal(0)]).toEqual(['0%', '0', '0:00', '0'])
})

test('gold carries its sign and thousands separators', () => {
  expect(formatGold(1970.71)).toBe('+1,971')
  expect(formatGold(-1812.6)).toBe('−1,813')
  expect(formatGold(-0.3)).toBe('0')
})

test('rates round like the report texts of the backend', () => {
  expect([0.625, 0.875, 0.5625, 0.7333].map(formatRate)).toEqual(['62%', '88%', '56%', '73%'])
})

test('durations are minutes and padded seconds', () => {
  expect(formatDuration(1879.9)).toBe('31:19')
  expect(formatDuration(1805)).toBe('30:05')
})

test('differences are signed, other counts are not', () => {
  expect(formatStat({ key: 'early_kill_diff_15', unit: 'count', value: 4.21 })).toBe('+4.2')
  expect(formatStat({ key: 'teamfight_kd', unit: 'count', value: 1.47 })).toBe('1.5')
})

test('interval and sample size', () => {
  expect(formatInterval({ ci_low: 0.22, ci_high: 0.64 })).toBe('22% to 64%')
  expect(formatInterval({ ci_low: null, ci_high: null })).toBeNull()
  expect(formatSample({ n: 14, games: 16 })).toBe('14 of 16')
  expect(formatSample({ n: 16, games: 16 })).toBe('16')
})

test('dates', () => {
  expect(formatMatchDate('2026-01-12 18:30:00')).toBe('12 Jan 2026')
  expect(formatMatchDate(null)).toBe('Not dated')
  expect(formatMatchDate('week 3')).toBe('week 3')
  expect(parseTimestamp('2026-12-31T18:25:08.2').toISOString()).toBe('2026-12-31T18:25:08.200Z')
})

test('evidence splits into columns and keeps unknown text whole', () => {
  expect(parseEvidence('Gold difference at 15: -300 (n=14), signal 43/100')).toEqual({ label: 'Gold difference at 15', value: '−300', n: 14, signal: 43 })
  expect(parseEvidence('Gold difference at 15: +1971 (n=14), signal 99/100').value).toBe('+1,971')
  expect(parseEvidence('First Baron: no data, left out')).toEqual({ label: 'First Baron', value: null, n: 0, signal: null })
  expect(parseEvidence('Something else').label).toBe('Something else')
})
