import { describe, expect, test } from 'claude-code/testing'

import { overlayRateLimits, parseList, parseSwitch } from '../hooks/band/parse'
import type { CswapState } from '../hooks/band/types'
import { LIST } from './fixtures/list'

const NOW = Date.UTC(2026, 11, 9, 9, 0)
const ok = (s: CswapState) => {
  if (s.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(s)}`)
  return s
}
const row = (extra: object) => JSON.stringify({ schemaVersion: 1, accounts: [{ number: 3, email: 'c@x.com', active: true, usageStatus: 'ok', ...extra }] })

describe('parseList', () => {
  test('reads accounts, names, plans and windows', () => {
    const s = ok(parseList(LIST, NOW))
    expect(s.fetchedAt).toBe(NOW)
    expect(s.accounts.length).toBe(2)
    expect(s.accounts.map(a => a.name)).toEqual(['alice', 'work'])
    expect(s.accounts[0]?.plan).toBe('Max 5x')
    expect(s.accounts[1]?.fiveHour?.pct).toBe(20)
    expect(s.accounts[1]?.active).toBe(true)
    expect(s.accounts[0]?.stale).toBe(false)
    expect(s.accounts[0]?.ageSeconds).toBe(12)
    expect(s.accounts[0]?.disabled).toBe(false)
  })

  test('falls back to the last good reading, marked stale', () => {
    const s = ok(parseList(row({ usage: null, usageStatus: 'unavailable', lastGoodUsage: { fiveHour: { pct: 33 } } }), NOW))
    expect(s.accounts[0]?.stale).toBe(true)
    expect(s.accounts[0]?.fiveHour?.pct).toBe(33)
    expect(s.accounts[0]?.status).toBe('unavailable')
  })

  test("a row cswap could not refresh carries the last good reading's age, as cswap 1.5 sends it", () => {
    const s = ok(parseList(row({ usage: null, usageStatus: 'unavailable', lastGoodUsage: { fiveHour: { pct: 40 } }, lastGoodFetchedAt: '2026-12-09T08:54:00Z', lastGoodAgeSeconds: 360.0 }), NOW))
    expect(s.accounts[0]?.stale).toBe(true)
    expect(s.accounts[0]?.ageSeconds).toBe(360)
  })

  test('a window the account does not have stays undefined, a null pct stays null', () => {
    const s = ok(parseList(row({ usage: { sevenDay: { pct: null, resetsAt: '2026-12-15T03:00:00Z' } } }), NOW))
    expect(s.accounts[0]?.fiveHour).toBeUndefined()
    expect(s.accounts[0]?.sevenDay?.pct).toBeNull()
  })

  test('disabled and usableAt come through', () => {
    const s = ok(parseList(row({ disabled: true, usableAt: '2026-12-09T10:00:00Z' }), NOW))
    expect(s.accounts[0]?.disabled).toBe(true)
    expect(s.accounts[0]?.usableAt).toBe('2026-12-09T10:00:00Z')
  })

  test('an error payload and unreadable output become error states', () => {
    expect(parseList('{"schemaVersion":1,"error":{"message":"boom"}}', 0)).toEqual({ kind: 'error', message: 'boom' })
    expect(parseList('{"schemaVersion":1,"error":"flat"}', 0)).toEqual({ kind: 'error', message: 'flat' })
    expect(parseList('not json', 0)).toEqual({ kind: 'error', message: 'unreadable cswap output' })
    expect(parseList('{"schemaVersion":1}', 0)).toEqual({ kind: 'error', message: 'unreadable cswap output' })
  })
})

describe('parseSwitch', () => {
  test('names from and to by alias or the part before @', () => {
    const out = JSON.stringify({ schemaVersion: 1, switched: true, from: { number: 1, email: 'a@x.com' }, to: { number: 2, email: 'b@x.com', alias: 'bee' }, reason: 'switched' })
    expect(parseSwitch(out)).toEqual({ ok: true, switched: true, from: 'a', to: 'bee' })
  })
  test('an already-active switch is ok but not switched', () => {
    const out = JSON.stringify({ switched: false, from: { email: 'a@x.com' }, to: { email: 'a@x.com' }, reason: 'already-active' })
    expect(parseSwitch(out)).toEqual({ ok: true, switched: false, from: 'a', to: 'a' })
  })
  test('an error payload or garbage is not ok', () => {
    expect(parseSwitch('{"schemaVersion":1,"error":{"message":"no such account"}}')).toEqual({ ok: false, message: 'no such account' })
    expect(parseSwitch('')).toEqual({ ok: false, message: 'unreadable cswap output' })
  })
})

describe('overlayRateLimits', () => {
  test("replaces only the active account's windows from the session's live limits", () => {
    const s = ok(overlayRateLimits(parseList(LIST, NOW), [
      { kind: 'five_hour', percentUsed: 77, resetsAt: '2026-12-09T16:00:00Z' },
      { kind: 'seven_day', percentUsed: 55 },
      { kind: 'spend_limit', percentUsed: 99 },
    ]))
    expect(s.accounts[1]?.fiveHour).toEqual({ pct: 77, resetsAt: '2026-12-09T16:00:00Z' })
    expect(s.accounts[1]?.sevenDay?.pct).toBe(55)
    expect(s.accounts[1]?.sevenDay?.resetsAt).toBe('2026-12-15T03:00:00+00:00')
    expect(s.accounts[0]?.fiveHour?.pct).toBe(41)
  })
  test("the session's live limits are fresh: no longer marked old", () => {
    const stale = parseList(row({ usage: null, usageStatus: 'unavailable', lastGoodUsage: { fiveHour: { pct: 40 } }, lastGoodAgeSeconds: 360 }), NOW)
    const s = ok(overlayRateLimits(stale, [{ kind: 'five_hour', percentUsed: 77 }]))
    expect(s.accounts[0]?.stale).toBe(false)
    expect(s.accounts[0]?.ageSeconds).toBeUndefined()
    expect(s.accounts[0]?.fiveHour?.pct).toBe(77)
  })
  test('limits of no window it knows leave the old mark alone', () => {
    const stale = parseList(row({ usage: null, usageStatus: 'unavailable', lastGoodUsage: { fiveHour: { pct: 40 } }, lastGoodAgeSeconds: 360 }), NOW)
    expect(ok(overlayRateLimits(stale, [{ kind: 'spend_limit', percentUsed: 9 }])).accounts[0]?.stale).toBe(true)
  })
  test('leaves non-ok states alone', () => {
    const missing: CswapState = { kind: 'missing' }
    expect(overlayRateLimits(missing, [{ kind: 'five_hour', percentUsed: 1 }])).toBe(missing)
  })
})
