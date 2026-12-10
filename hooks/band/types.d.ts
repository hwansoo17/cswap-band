// One usage window as cswap reports it: percent used (null when the API gave none) and when it resets.
export type Win = { pct: number | null; resetsAt?: string }

export type Account = {
  number: number
  email: string
  /** alias, else the part of the email before '@' */
  name: string
  active: boolean
  plan?: string
  fiveHour?: Win
  sevenDay?: Win
  disabled: boolean
  usableAt?: string
  /** cswap's usageStatus: ok, unavailable, token_expired, relogin_required, api_key, ... */
  status: string
  /** the windows are cswap's last good reading, too old to act on */
  stale: boolean
  ageSeconds?: number
}

export type CswapState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; accounts: Account[]; fetchedAt: number }

export type SwitchResult = { ok: true; switched: boolean; from?: string; to?: string } | { ok: false; message: string }

export type Tone = 'suggestion' | 'warning' | 'error'

export type AutoState = { enabled: boolean; warn?: 'no-target' | 'error'; lastError?: string }

// Today's and the last seven days' API-price cost, by account email.
export type Costs = { today: Record<string, number>; week: Record<string, number> }

export type BandState = { cswap: CswapState; expanded: boolean; auto: AutoState; costs: Costs; busy: boolean }

declare module 'claude-code' {
  interface PluginState {
    'cswap-band': { band: BandState; lastUsd: number | null }
  }
}
