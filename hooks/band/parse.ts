import type { Account, CswapState, SwitchResult, Win } from './types'

type Json = Record<string, unknown>
const UNREADABLE = 'unreadable cswap output'

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function json(stdout: string): Json | undefined {
  try {
    const v: unknown = JSON.parse(stdout)
    return isObj(v) ? v : undefined
  } catch {
    return undefined
  }
}

// cswap's handled-error payload: {"error": {"message": ...}} or {"error": "..."}.
function errorOf(o: Json): string | undefined {
  const e = o.error
  if (e === undefined) return undefined
  return str(e) ?? (isObj(e) ? str(e.message) : undefined) ?? 'cswap error'
}

export const nameOf = (o: Json): string => str(o.alias) ?? (str(o.email) ?? '?').split('@')[0] ?? '?'

function win(v: unknown): Win | undefined {
  if (!isObj(v)) return undefined
  const resetsAt = str(v.resetsAt)
  return { pct: num(v.pct) ?? null, ...(resetsAt !== undefined && { resetsAt }) }
}

function account(o: Json): Account {
  const live = isObj(o.usage) ? o.usage : undefined
  const usage = live ?? (isObj(o.lastGoodUsage) ? o.lastGoodUsage : undefined)
  const fiveHour = win(usage?.fiveHour)
  const sevenDay = win(usage?.sevenDay)
  const plan = isObj(o.plan) ? str(o.plan.label) : undefined
  const usableAt = str(o.usableAt)
  // cswap sends usageAgeSeconds with a live reading and lastGoodAgeSeconds with the last good one.
  const ageSeconds = num(live !== undefined ? o.usageAgeSeconds : o.lastGoodAgeSeconds)
  return {
    number: num(o.number) ?? 0,
    email: str(o.email) ?? '',
    name: nameOf(o),
    active: o.active === true,
    disabled: o.disabled === true,
    status: str(o.usageStatus) ?? 'unavailable',
    stale: live === undefined && usage !== undefined,
    ...(plan !== undefined && { plan }),
    ...(fiveHour !== undefined && { fiveHour }),
    ...(sevenDay !== undefined && { sevenDay }),
    ...(usableAt !== undefined && { usableAt }),
    ...(ageSeconds !== undefined && { ageSeconds }),
  }
}

export function parseList(stdout: string, now: number): CswapState {
  const o = json(stdout)
  if (o === undefined) return { kind: 'error', message: UNREADABLE }
  const err = errorOf(o)
  if (err !== undefined) return { kind: 'error', message: err }
  if (!Array.isArray(o.accounts)) return { kind: 'error', message: UNREADABLE }
  return { kind: 'ok', accounts: o.accounts.filter(isObj).map(account), fetchedAt: now }
}

export function parseSwitch(stdout: string): SwitchResult {
  const o = json(stdout)
  if (o === undefined) return { ok: false, message: UNREADABLE }
  const err = errorOf(o)
  if (err !== undefined) return { ok: false, message: err }
  const from = isObj(o.from) ? nameOf(o.from) : undefined
  const to = isObj(o.to) ? nameOf(o.to) : undefined
  return { ok: true, switched: o.switched === true, ...(from !== undefined && { from }), ...(to !== undefined && { to }) }
}

const KINDS: Readonly<Record<string, 'fiveHour' | 'sevenDay'>> = { five_hour: 'fiveHour', seven_day: 'sevenDay' }

// The session's last API response knows the active account's windows before cswap's next poll does.
export function overlayRateLimits(
  state: CswapState,
  limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[],
): CswapState {
  if (state.kind !== 'ok') return state
  const accounts = state.accounts.map(a => {
    if (!a.active) return a
    let next = { ...a }
    for (const l of limits) {
      const field = KINDS[l.kind]
      if (field === undefined) continue
      const resetsAt = l.resetsAt ?? a[field]?.resetsAt
      next[field] = { pct: l.percentUsed, ...(resetsAt !== undefined && { resetsAt }) }
      // A live figure from this session: no longer cswap's old reading.
      if (next.stale) {
        const { ageSeconds: _, ...fresh } = next
        next = { ...fresh, stale: false }
      }
    }
    return next
  })
  return { ...state, accounts }
}
