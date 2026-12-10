import { describe, expect, test } from 'claude-code/testing'

import { cellWidth, countdown, freeAt, money, needsLogin, tone } from '../hooks/band/format'

const NOW = Date.UTC(2026, 11, 9, 9, 0)
const iso = (ms: number) => new Date(NOW + ms).toISOString()
const MIN = 60_000
const pad = (n: number) => String(n).padStart(2, '0')

describe('format', () => {
  test('tone follows the 80 and 95 lines, and a limited window is red', () => {
    expect([tone(79.9, false), tone(80, false), tone(95, false), tone(10, true), tone(null, false)]).toEqual(['suggestion', 'warning', 'error', 'error', 'suggestion'])
  })

  test('countdown prints the two largest units and never goes negative', () => {
    expect(countdown(iso((4 * 60 + 36) * MIN), NOW)).toBe('4h 36m')
    expect(countdown(iso((3 * 24 * 60 + 23 * 60) * MIN), NOW)).toBe('3d 23h')
    expect(countdown(iso(59_000), NOW)).toBe('1m')
    expect(countdown(iso(-5 * MIN), NOW)).toBe('now')
    expect(countdown(undefined, NOW)).toBe('')
    expect(countdown('not a date', NOW)).toBe('')
  })

  test('money is dollars with cents and thousands separators', () => {
    expect([money(12.4), money(0), money(1234.5)]).toEqual(['$12.40', '$0.00', '$1,234.50'])
  })

  test('freeAt says the local time today, or the date otherwise', () => {
    const today = new Date(NOW)
    const later = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 5)
    expect(freeAt(later.toISOString(), later.getTime() - 60 * MIN)).toBe('free at 23:05')
    const next = new Date(today.getFullYear(), 11, 15, 12, 0)
    expect(freeAt(next.toISOString(), new Date(today.getFullYear(), 11, 9, 9, 0).getTime())).toBe(`free Dec 15 ${pad(12)}:00`)
  })

  test('needsLogin is true only for a login that has to be renewed', () => {
    expect(['token_expired', 'relogin_required', 'no_credentials'].every(needsLogin)).toBe(true)
    expect(['ok', 'unavailable', 'api_key', 'keychain_unavailable', 'foreign_credential'].some(needsLogin)).toBe(false)
  })
})

describe('cellWidth', () => {
  test('a terminal cell per letter; Hangul and other wide letters take two', () => {
    expect(cellWidth('alice')).toBe(5)
    expect(cellWidth('팀계정')).toBe(6)
    expect(cellWidth('a팀')).toBe(3)
    expect(cellWidth('')).toBe(0)
  })
})
