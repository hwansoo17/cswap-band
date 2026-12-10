import { describe, expect, test } from 'claude-code/testing'

import { costDelta, dataDir, dayKey, readCosts, record, sumCosts } from '../hooks/band/ledger'
import { fakeHost } from './fixtures/host'

const NOW = new Date(2026, 11, 9, 12, 0).getTime() // local noon, Dec 9
const DAY = 86_400_000
// The kit has no toBeCloseTo: compare money rounded to a millionth of a dollar.
const r6 = (n: number | undefined) => Math.round((n ?? NaN) * 1e6) / 1e6
const line = (email: string, usd: number) => JSON.stringify({ ts: NOW, email, usd, session: 's' })

describe('costDelta', () => {
  test('counts only growth past a baseline', () => {
    expect(costDelta(undefined, 3.2)).toEqual({ delta: 0, base: 3.2 })
    expect(r6(costDelta(0, 0.3).delta)).toBe(0.3)
    expect(r6(costDelta(3.2, 3.5).delta)).toBe(0.3)
    expect(costDelta(3.2, 3.5).base).toBe(3.5)
  })
  test('a cost that went down (after /clear) resets the baseline and counts nothing', () => {
    expect(costDelta(3.5, 0.4)).toEqual({ delta: 0, base: 0.4 })
  })
})

describe('sumCosts', () => {
  test('today is today only; the week is today and the six days before', () => {
    const today = dayKey(NOW)
    expect(today).toBe('2026-12-09')
    const costs = sumCosts(
      [
        { day: today, text: `${line('a@x.com', 1.5)}\n${line('a@x.com', 0.5)}\n${line('b@x.com', 2)}\nnot json\n` },
        { day: dayKey(NOW - 6 * DAY), text: line('a@x.com', 10) },
        { day: dayKey(NOW - 7 * DAY), text: line('a@x.com', 100) },
      ],
      today,
    )
    expect(costs.today).toEqual({ 'a@x.com': 2, 'b@x.com': 2 })
    expect(costs.week).toEqual({ 'a@x.com': 12, 'b@x.com': 2 })
  })
})

describe('files', () => {
  test('dataDir follows XDG_CONFIG_HOME, then HOME', async () => {
    expect(await dataDir(fakeHost({ env: { XDG_CONFIG_HOME: '/x', HOME: '/h' } }).host)).toBe('/x/cswap-band')
    expect(await dataDir(fakeHost({ env: { HOME: '/h' } }).host)).toBe('/h/.config/cswap-band')
    expect(await dataDir(fakeHost({ env: { USERPROFILE: 'C:/Users/u' } }).host)).toBe('C:/Users/u/.config/cswap-band')
  })

  test('each session writes its own daily file, and the totals add them up', async () => {
    const { host, files } = fakeHost({ env: { HOME: '/h' }, now: NOW })
    await record(host, { ts: NOW, email: 'a@x.com', usd: 0.3, session: 'one' })
    await record(host, { ts: NOW + 1000, email: 'a@x.com', usd: 0.25, session: 'one' })
    await record(host, { ts: NOW + 2000, email: 'b@x.com', usd: 1, session: 'two' })
    await record(host, { ts: NOW - 8 * DAY, email: 'a@x.com', usd: 50, session: 'old' })
    expect([...files.keys()].sort()).toEqual([
      '/h/.config/cswap-band/ledger/2026-12-01.old.jsonl',
      '/h/.config/cswap-band/ledger/2026-12-09.one.jsonl',
      '/h/.config/cswap-band/ledger/2026-12-09.two.jsonl',
    ])
    const costs = await readCosts(host, NOW)
    expect(r6(costs.today['a@x.com'])).toBe(0.55)
    expect(costs.today['b@x.com']).toBe(1)
    expect(r6(costs.week['a@x.com'])).toBe(0.55)
  })

  test('no ledger yet reads as zero', async () => {
    const { host } = fakeHost({ env: { HOME: '/h' }, now: NOW })
    expect(await readCosts(host, NOW)).toEqual({ today: {}, week: {} })
  })
})
