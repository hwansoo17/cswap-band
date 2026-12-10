import type { Tone } from './types'

export function tone(pct: number | null, limited: boolean): Tone {
  if (limited || (pct !== null && pct >= 95)) return 'error'
  if (pct !== null && pct >= 80) return 'warning'
  return 'suggestion'
}

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// Time left until a reset, in its two largest units: "3d 23h", "4h 36m", "12m"; "now" once it has passed.
export function countdown(resetsAt: string | undefined, now: number): string {
  if (resetsAt === undefined) return ''
  const at = Date.parse(resetsAt)
  if (Number.isNaN(at)) return ''
  const left = at - now
  if (left <= 0) return 'now'
  if (left >= DAY) return `${Math.floor(left / DAY)}d ${Math.floor((left % DAY) / HOUR)}h`
  if (left >= HOUR) return `${Math.floor(left / HOUR)}h ${Math.floor((left % HOUR) / MIN)}m`
  return `${Math.max(1, Math.ceil(left / MIN))}m`
}

const thousands = (digits: string) => {
  let out = ''
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ','
    out += digits[i]
  }
  return out
}

export function money(usd: number): string {
  const [whole = '0', cents = '00'] = Math.max(0, usd).toFixed(2).split('.')
  return `$${thousands(whole)}.${cents}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

// When a limited account can serve again, in local time.
export function freeAt(iso: string, now: number): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const today = new Date(now)
  const hm = `${pad(at.getHours())}:${pad(at.getMinutes())}`
  const sameDay = at.getFullYear() === today.getFullYear() && at.getMonth() === today.getMonth() && at.getDate() === today.getDate()
  return sameDay ? `free at ${hm}` : `free ${MONTHS[at.getMonth()]} ${at.getDate()} ${hm}`
}

const RELOGIN = new Set(['token_expired', 'relogin_required', 'no_credentials'])
export const needsLogin = (status: string): boolean => RELOGIN.has(status)

// How many terminal cells a name takes: Hangul, CJK and full-width forms take two, everything else one.
export function cellWidth(s: string): number {
  let w = 0
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0
    const wide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6)
    w += wide ? 2 : 1
  }
  return w
}
