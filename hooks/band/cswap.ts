import { parseList, parseSwitch } from './parse'
import type { Host } from './host'
import type { CswapState, SwitchResult } from './types'

export type Run = { kind: 'missing' } | { kind: 'timeout' } | { kind: 'done'; exitCode: number; stdout: string; stderr: string }

// A list only reads. A switch or an auto check may wait on the network and the keychain, and a kill in the middle
// of one is worse than a long wait; auto stays under the minute timer so two checks never overlap.
const LIST_MS = 15_000
const SWITCH_MS = 120_000
const AUTO_MS = 50_000
const TIMED_OUT = 'cswap timed out'

// The executable that last started, tried first next time. `uv tool install` puts cswap in ~/.local/bin,
// which a VS Code-launched Claude Code often does not have on PATH.
let working: string | undefined

async function candidates($: Host): Promise<string[]> {
  const windows = (await $.env.get('OS')) === 'Windows_NT'
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  const all = ['cswap']
  if (home !== undefined) all.push(windows ? `${home}\\.local\\bin\\cswap.exe` : `${home}/.local/bin/cswap`)
  return working !== undefined && all.includes(working) ? [working, ...all.filter(c => c !== working)] : all
}

// The engine's run rejects both when the command cannot start and when it is still running at the timeout
// (and kills it). Only the first means try the next executable; a timed-out cswap did start, and running a
// switch again would repeat it.
export async function runCswap($: Host, args: readonly string[], timeoutMs = LIST_MS): Promise<Run> {
  for (const exe of await candidates($)) {
    const started = await $.clock.now()
    try {
      const r = await $.process.run([exe, ...args], { timeoutMs })
      working = exe
      return { kind: 'done', exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr }
    } catch {
      if ((await $.clock.now()) - started >= timeoutMs) return { kind: 'timeout' }
      if (working === exe) working = undefined
    }
  }
  return { kind: 'missing' }
}

export async function fetchList($: Host): Promise<CswapState> {
  const run = await runCswap($, ['list', '--json'])
  if (run.kind === 'missing') return { kind: 'missing' }
  if (run.kind === 'timeout') return { kind: 'error', message: TIMED_OUT }
  return parseList(run.stdout, await $.clock.now())
}

export async function switchTo($: Host, target: number | 'best'): Promise<SwitchResult> {
  const args = target === 'best' ? ['switch', '--strategy', 'best', '--json'] : ['switch', String(target), '--json']
  const run = await runCswap($, args, SWITCH_MS)
  if (run.kind === 'missing') return { ok: false, message: 'cswap not found' }
  if (run.kind === 'timeout') return { ok: false, message: TIMED_OUT }
  return parseSwitch(run.stdout)
}

export function autoOnce($: Host): Promise<Run> {
  return runCswap($, ['auto', '--once', '--json'], AUTO_MS)
}
