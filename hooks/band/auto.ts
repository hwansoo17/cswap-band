import { autoOnce, type Run } from './cswap'
import type { Host } from './host'
import { dataDir } from './ledger'
import type { AutoState } from './types'

export type { AutoState }
export type Leader = { owner: string; heartbeat: number }
type Outcome = { switched: boolean; warn?: 'no-target' | 'error'; lastError?: string }

// A window whose leader has not beaten for this long is taken over.
export const STALE_MS = 180_000

export function decideLeader(file: Leader | null, me: string, now: number): { lead: boolean; write?: Leader } {
  if (file !== null && file.owner !== me && now - file.heartbeat <= STALE_MS) return { lead: false }
  return { lead: true, write: { owner: me, heartbeat: now } }
}

const lastLine = (text: string) => text.split('\n').map(l => l.trim()).filter(l => l !== '').at(-1)

// cswap auto --once exit codes: 0 switched, 1 error, 2 nothing to do, 3 blocked (no viable target).
export function outcome(run: Run): Outcome {
  if (run.kind === 'missing') return { switched: false, warn: 'error', lastError: 'cswap not found' }
  if (run.kind === 'timeout') return { switched: false, warn: 'error', lastError: 'cswap auto timed out' }
  if (run.exitCode === 0) return { switched: true }
  if (run.exitCode === 2) return { switched: false }
  if (run.exitCode === 3) return { switched: false, warn: 'no-target' }
  const lastError = (run.exitCode === 1 ? lastLine(run.stderr) : undefined) ?? 'cswap auto failed'
  return { switched: false, warn: 'error', lastError }
}

async function readJson($: Host, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path))
  } catch {
    return undefined
  }
}

async function autoFile($: Host): Promise<string> {
  return `${await dataDir($)}/auto.json`
}
async function leaderFile($: Host): Promise<string> {
  return `${await dataDir($)}/auto-leader.json`
}

function leaderOf(v: unknown): Leader | null {
  if (typeof v !== 'object' || v === null) return null
  const { owner, heartbeat } = v as Partial<Leader>
  return typeof owner === 'string' && typeof heartbeat === 'number' ? { owner, heartbeat } : null
}

export async function readEnabled($: Host): Promise<boolean> {
  const v = await readJson($, await autoFile($))
  return typeof v === 'object' && v !== null && (v as { enabled?: unknown }).enabled === true
}

export async function writeEnabled($: Host, enabled: boolean): Promise<void> {
  await $.fs.write(await autoFile($), JSON.stringify({ enabled }))
}

// One pass of the timer: only the leading window, and only with auto on, asks cswap to check once.
export async function tick($: Host, me: string, now: number): Promise<{ ran: boolean } & Outcome> {
  if (!(await readEnabled($))) return { ran: false, switched: false }
  const file = await leaderFile($)
  const decision = decideLeader(leaderOf(await readJson($, file)), me, now)
  if (!decision.lead) return { ran: false, switched: false }
  if (decision.write !== undefined) await $.fs.write(file, JSON.stringify(decision.write))
  return { ran: true, ...outcome(await autoOnce($)) }
}

// A closing window empties the leader file, so another takes the lead on its next tick.
// (Emptied rather than removed: the engine's $.fs has no remove in this Claude Code.)
export async function release($: Host, me: string): Promise<void> {
  const file = await leaderFile($)
  if (leaderOf(await readJson($, file))?.owner === me) await $.fs.write(file, '{}')
}
