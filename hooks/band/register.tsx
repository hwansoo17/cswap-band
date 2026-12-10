import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { readEnabled, release, tick, writeEnabled } from './auto'
import { fetchList, switchTo } from './cswap'
import { costDelta, readCosts, record } from './ledger'
import { overlayRateLimits } from './parse'
import type { CswapState } from './types'
import { bandView, type Actions, type BandState } from './view'

const EMPTY: BandState = { cswap: { kind: 'loading' }, expanded: false, auto: { enabled: false }, costs: { today: {}, week: {} }, busy: false }
const band = atom({ plugin: 'cswap-band', key: 'band' } as const, EMPTY)
// The session's cost at the last reading: the baseline the next reply's cost is measured from.
const lastUsd = atom({ plugin: 'cswap-band', key: 'lastUsd' } as const, null as number | null)

const MINUTE = 60_000

let refreshing: Promise<void> | undefined
let timer: { cancel: () => void } | undefined
// Replies are handled one after another, so two quick ones never read the same baseline.
let afterTurns: Promise<void> = Promise.resolve()

const activeOf = (s: CswapState) => (s.kind === 'ok' ? (s.accounts.find(a => a.active) ?? s.accounts[0]) : undefined)

// cswap list, the cost ledger and the Auto switch, read again; overlapping calls share one run.
function refresh($: EngineInterface): Promise<void> {
  refreshing ??= (async () => {
    const now = await $.clock.now()
    const [cswap, costs, enabled] = await Promise.all([fetchList($), readCosts($, now), readEnabled($)])
    await update($, band, b => ({ ...b, cswap, costs, auto: { ...b.auto, enabled } }))
  })().finally(() => {
    refreshing = undefined
  })
  return refreshing
}

async function autoTick($: EngineInterface): Promise<void> {
  const before = activeOf((await read($, band)).cswap)?.name
  const r = await tick($, await $.session.id(), await $.clock.now())
  if (!r.ran) return
  await update($, band, b => ({
    ...b,
    auto: { enabled: b.auto.enabled, ...(r.warn !== undefined && { warn: r.warn }), ...(r.lastError !== undefined && { lastError: r.lastError }) },
  }))
  if (!r.switched) return
  await refresh($)
  const after = activeOf((await read($, band)).cswap)?.name
  $.ui.toast(`Auto-switched: ${before ?? '?'} → ${after ?? '?'}`)
}

async function baseline($: EngineInterface): Promise<void> {
  const usd = (await $.session.usage()).cost?.usd ?? 0
  await update($, lastUsd, () => usd)
}

// The account signed in right now: Claude Code's own record, else the active row of the last cswap list.
async function signedInEmail($: EngineInterface): Promise<string | undefined> {
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  try {
    const config = JSON.parse(await $.fs.read(`${dir}/.claude.json`)) as { oauthAccount?: { emailAddress?: unknown } }
    const email = config.oauthAccount?.emailAddress
    if (typeof email === 'string' && email !== '') return email
  } catch {
    // fall back to cswap's view
  }
  return activeOf((await read($, band)).cswap)?.email
}

async function afterTurn($: EngineInterface): Promise<void> {
  const usage = await $.session.usage()
  await update($, band, b => ({ ...b, cswap: overlayRateLimits(b.cswap, usage.rateLimits ?? []) }))
  const usd = usage.cost?.usd
  if (usd !== undefined) {
    const { delta, base } = costDelta((await read($, lastUsd)) ?? undefined, usd)
    await update($, lastUsd, () => base)
    const email = delta > 0 ? await signedInEmail($) : undefined
    if (email !== undefined) {
      const now = await $.clock.now()
      await record($, { ts: now, email, usd: delta, session: await $.session.id() })
      const costs = await readCosts($, now)
      await update($, band, b => ({ ...b, costs }))
    }
  }
  await autoTick($)
}

function fail($: EngineInterface): (err: unknown) => void {
  return err => $.ui.status(`cswap-band: ${err instanceof Error ? err.message : String(err)}`)
}

async function doSwitch($: EngineInterface, target: number | 'best'): Promise<void> {
  await update($, band, b => ({ ...b, busy: true }))
  const r = await switchTo($, target)
  $.ui.toast(r.ok ? (r.switched ? `Switched: ${r.from ?? '?'} → ${r.to ?? '?'}` : `Already on ${r.to ?? '?'}`) : r.message)
  await update($, band, b => ({ ...b, busy: false, expanded: false }))
  await refresh($)
}

function actions($: EngineInterface): Actions {
  const run = (work: Promise<unknown>) => void work.catch(fail($))
  return {
    toggleList: () => run(update($, band, b => ({ ...b, expanded: !b.expanded }))),
    pick: n => run(doSwitch($, n)),
    best: () => run(doSwitch($, 'best')),
    refresh: () => run(refresh($)),
    toggleAuto: () =>
      run(
        (async () => {
          const enabled = !(await read($, band)).auto.enabled
          await writeEnabled($, enabled)
          await update($, band, b => ({ ...b, auto: { enabled } }))
        })(),
      ),
    showError: () => run(read($, band).then(b => $.ui.toast(b.auto.lastError ?? 'auto-switch: no error recorded'))),
  }
}

// The minute timer, started once. A hot reload stops it with no new session.start, so a reply or a
// /clear starts it again too.
function arm($: EngineInterface): void {
  timer ??= $.clock.every(MINUTE, () => {
    void refresh($)
      .then(() => autoTick($))
      .catch(fail($))
  })
}

async function start($: EngineInterface): Promise<void> {
  await baseline($)
  void refresh($).catch(fail($))
  arm($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await start($).catch(fail($))
    return result
  }).catch(($, e, next) => next(e))

  // /clear, /resume and /branch go on as another session: measure its cost from where it stands now.
  on('command.run', { command: ['clear', 'resume', 'branch'] }, async ($, e, next) => {
    const result = await next(e)
    await baseline($).catch(fail($))
    void refresh($).catch(fail($))
    arm($)
    return result
  }).catch(($, e, next) => next(e))

  // The window's own replies only: a subagent's turn ends inside one, which books its cost and checks then.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    arm($)
    afterTurns = afterTurns.then(() => afterTurn($)).catch(fail($))
    return result
  }).catch(($, e, next) => next(e))

  // /clear and /resume end a session but not the process, and no session.start follows: keep the timer.
  on('session.end', async ($, e, next) => {
    if (e.reason !== 'clear' && e.reason !== 'resume') {
      timer?.cancel()
      timer = undefined
    }
    await release($, e.sessionId).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    // Other mods share this slot: draw theirs below ours.
    const below = await next(e).catch(() => undefined)
    const mine = bandView($.ui.resolve(e), await read($, band), actions($), e.surface, e.props.bodyColumns, await $.clock.now())
    if (!below) return mine
    const { Box } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {mine}
        {below}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
