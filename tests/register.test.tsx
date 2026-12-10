import { describe, expect, mock, test } from 'claude-code/testing'

import { BAND } from './fixtures/band'
import { LIST } from './fixtures/list'

type Body = Parameters<typeof test>[1]
type On = Parameters<Extract<Body, Function>>[1]
type Engine = Parameters<Extract<Body, Function>>[0]
type Clock = { advance: (ms: number) => Promise<void> }

const NOW = Date.UTC(2026, 11, 9, 8, 54)
const HOME = '/home/u'
const DIR = `${HOME}/.config/cswap-band`
const SWITCHED = JSON.stringify({ switched: true, from: { email: 'team@example.com', alias: 'work' }, to: { email: 'alice@example.com' } })

// Everything beneath the plugin: clock, store, env, files in a Map, cswap answering from the fixture, the session.
function world(on: On, files: Record<string, string> = {}) {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  mock.env(on, { HOME })
  const fs = new Map(Object.entries({ [`${HOME}/.claude.json`]: JSON.stringify({ oauthAccount: { emailAddress: 'team@example.com' } }), ...files }))
  const parent = (p: string) => p.slice(0, p.lastIndexOf('/'))
  on('fs.read', ($, e) => (fs.has(e.path) ? { value: fs.get(e.path) as string } : ({ deny: `ENOENT: ${e.path}` } as never)))
  on('fs.write', ($, e) => (fs.set(e.path, e.text), { value: undefined }))
  on('fs.list', ($, e) => {
    const names = [...fs.keys()].filter(p => parent(p) === e.path).map(p => ({ name: p.slice(e.path.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))
    return names.length > 0 ? { value: names } : ({ deny: `ENOENT: ${e.path}` } as never)
  })
  const calls: string[][] = []
  on('process.run', ($, e) => {
    calls.push(e.argv.slice(1))
    const cmd = e.argv[1]
    const stdout = cmd === 'list' ? LIST : cmd === 'switch' ? SWITCHED : ''
    return { value: { exitCode: cmd === 'auto' ? 2 : 0, stdout, stderr: '' } } as never
  })
  const session = { usd: 0, rateLimits: [] as { kind: string; percentUsed: number; resetsAt?: string }[] }
  on('session.id', () => ({ value: 's1' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: session.rateLimits, cost: { usd: session.usd } } }) as never)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const toasts: string[] = []
  on('ui.toast', ($, e) => (toasts.push(String(e.text)), { value: undefined }) as never)
  return { clock, fs, calls, session, toasts }
}

const start = async ($: Engine, clock: Clock) => {
  await $.session.start({ cwd: '/work', surface: null } as never)
  await clock.advance(0)
}
const end = async ($: Engine, clock: Clock, reason: string) => {
  await $.session.end({ reason, sessionId: 's1', resume: {} } as never)
  await clock.advance(0)
}
const turn = async ($: Engine, clock: Clock) => {
  await $.turn.complete({ answer: '', durationMs: 1000 } as never)
  await clock.advance(0)
}
type Mounted = {
  find: (q: object) => Promise<{ text?: string; props?: Record<string, unknown> } | undefined>
  findAll: (q: object) => Promise<readonly unknown[]>
}
// What the band says: its text, and on VS Code the card image's markup.
// The band's text and every image's source (the figures are drawn in one).
const bandText = async (ui: Mounted) =>
  `${(await ui.find({ type: 'Box' }))?.text ?? ''} ${((await ui.findAll({ type: 'Svg' })) as { props?: { source?: unknown } }[]).map(s => String(s.props?.source ?? '')).join(' ')}`
const ledgerRows = (fs: Map<string, string>) =>
  [...fs.entries()]
    .filter(([p]) => p.startsWith(`${DIR}/ledger/`))
    .flatMap(([, text]) => text.trim().split('\n'))
    .map(l => JSON.parse(l) as { email: string; usd: number })
const cents = (n: number) => Math.round(n * 100) / 100

describe('the band', () => {
  test('after the session starts it shows the active account from cswap list', async ($, on) => {
    const { clock, calls } = world(on)
    await start($, clock)
    expect(calls).toContainEqual(['list', '--json'])
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...BAND })
    const account = await ui.find({ key: 'account' })
    const options = (account?.props?.options ?? []) as { value: string; label?: string }[]
    expect(options.find(o => o.value === account?.props?.value)?.label).toBe('work')
    const text = await bandText(ui)
    expect(text).toContain('20%')
    expect(text).toContain('50%')
    await ui.unmount()
  })

  test('picking another account switches to it, says so, then reads the list again', async ($, on) => {
    const { clock, calls, toasts } = world(on)
    await start($, clock)
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...BAND })
    const before = calls.length
    await ui.select({ key: 'account', value: '1' })
    await clock.advance(0)
    expect(calls.slice(before)).toEqual([['switch', '1', '--json'], ['list', '--json']])
    expect(toasts).toContain('Switched: work → alice')
    await ui.unmount()
  })

  test('the Auto switch writes the shared file', async ($, on) => {
    const { clock, fs } = world(on)
    await start($, clock)
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...BAND })
    await ui.press({ key: 'auto' })
    await clock.advance(0)
    expect(JSON.parse(fs.get(`${DIR}/auto.json`) ?? '{}')).toEqual({ enabled: true })
    expect((await ui.find({ key: 'auto' }))?.text?.trim()).toBe('Auto')
    await ui.unmount()
  })
})

describe('the minute timer', () => {
  test('with auto on, one cswap auto --once a minute', async ($, on) => {
    const { clock, calls } = world(on, { [`${DIR}/auto.json`]: '{"enabled":true}' })
    await start($, clock)
    const before = calls.length
    await clock.advance(60_000)
    expect(calls.slice(before).filter(c => c[0] === 'auto')).toEqual([['auto', '--once', '--json']])
  })

  test('with auto off, no cswap auto, and the list is read again', async ($, on) => {
    const { clock, calls } = world(on)
    await start($, clock)
    await clock.advance(60_000)
    expect(calls.some(c => c[0] === 'auto')).toBe(false)
    expect(calls.filter(c => c[0] === 'list').length).toBe(2)
  })

  test('/clear and /resume do not stop it: the process goes on with no new session.start', async ($, on) => {
    const { clock, calls } = world(on)
    await start($, clock)
    await end($, clock, 'clear')
    await end($, clock, 'resume')
    const lists = calls.filter(c => c[0] === 'list').length
    await clock.advance(60_000)
    expect(calls.filter(c => c[0] === 'list').length).toBe(lists + 1)
  })

  test('a session that really ends stops it', async ($, on) => {
    const { clock, calls } = world(on)
    await start($, clock)
    await end($, clock, 'prompt_input_exit')
    const lists = calls.filter(c => c[0] === 'list').length
    await clock.advance(60_000)
    expect(calls.filter(c => c[0] === 'list').length).toBe(lists)
  })

  test('a copy that never heard session.start (a hot reload) starts it at the next reply', async ($, on) => {
    const { clock, calls } = world(on)
    await turn($, clock)
    const lists = calls.filter(c => c[0] === 'list').length
    await clock.advance(60_000)
    expect(calls.filter(c => c[0] === 'list').length).toBe(lists + 1)
  })
})

describe('after each reply', () => {
  test("the reply's cost goes to the account signed in now", async ($, on) => {
    const { clock, fs, session } = world(on)
    await start($, clock)
    session.usd = 0.3
    await turn($, clock)
    session.usd = 0.55
    await turn($, clock)
    const rows = ledgerRows(fs)
    expect(rows.map(r => r.email)).toEqual(['team@example.com', 'team@example.com'])
    expect(rows.map(r => cents(r.usd))).toEqual([0.3, 0.25])
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...BAND })
    expect(await bandText(ui)).toContain('$0.55')
    await ui.unmount()
  })

  test("a resumed session's earlier cost is not counted", async ($, on) => {
    const { clock, fs, session } = world(on)
    session.usd = 4
    await start($, clock)
    session.usd = 4.1
    await turn($, clock)
    expect(ledgerRows(fs).map(r => cents(r.usd))).toEqual([0.1])
  })

  test("a subagent's turn runs no cswap check and books no cost: the main turn does", async ($, on) => {
    const { clock, calls, fs, session } = world(on, { [`${DIR}/auto.json`]: '{"enabled":true}' })
    await start($, clock)
    const before = calls.length
    session.usd = 0.2
    await $.turn.complete({ answer: '', durationMs: 1000, agentId: 'a1' } as never)
    await clock.advance(0)
    expect(calls.slice(before).some(c => c[0] === 'auto')).toBe(false)
    expect(ledgerRows(fs)).toEqual([])
    await turn($, clock)
    expect(calls.slice(before).filter(c => c[0] === 'auto').length).toBe(1)
    expect(ledgerRows(fs).map(r => cents(r.usd))).toEqual([0.2])
  })

  test("the session's live limits show at once, without asking cswap", async ($, on) => {
    const { clock, calls, session } = world(on)
    await start($, clock)
    const lists = calls.filter(c => c[0] === 'list').length
    session.rateLimits = [{ kind: 'five_hour', percentUsed: 77 }]
    await turn($, clock)
    expect(calls.filter(c => c[0] === 'list').length).toBe(lists)
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...BAND })
    expect(await bandText(ui)).toContain('77%')
    await ui.unmount()
  })
})
