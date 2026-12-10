import { describe, expect, test } from 'claude-code/testing'

import { STALE_MS, decideLeader, outcome, readEnabled, release, tick, writeEnabled } from '../hooks/band/auto'
import { fakeHost } from './fixtures/host'

const DIR = '/h/.config/cswap-band'
const LEADER = `${DIR}/auto-leader.json`
const AUTO = `${DIR}/auto.json`
const done = (exitCode: number, stderr = '') => ({ kind: 'done' as const, exitCode, stdout: '', stderr })

describe('decideLeader', () => {
  test('no leader yet: take it', () => {
    expect(decideLeader(null, 'a', 0)).toEqual({ lead: true, write: { owner: 'a', heartbeat: 0 } })
  })
  test('another window beat a minute ago: leave it', () => {
    expect(decideLeader({ owner: 'b', heartbeat: 0 }, 'a', 60_000)).toEqual({ lead: false })
  })
  test("another window's heartbeat is older than three minutes: take over", () => {
    expect(decideLeader({ owner: 'b', heartbeat: 0 }, 'a', STALE_MS + 1)).toEqual({ lead: true, write: { owner: 'a', heartbeat: STALE_MS + 1 } })
  })
  test('our own: keep leading and beat again', () => {
    expect(decideLeader({ owner: 'a', heartbeat: 0 }, 'a', 60_000)).toEqual({ lead: true, write: { owner: 'a', heartbeat: 60_000 } })
  })
})

describe('outcome', () => {
  test("maps cswap auto --once's exit codes", () => {
    expect(outcome(done(0))).toEqual({ switched: true })
    expect(outcome(done(2))).toEqual({ switched: false })
    expect(outcome(done(3))).toEqual({ switched: false, warn: 'no-target' })
    expect(outcome(done(1, 'warming up\nusage API timed out\n\n'))).toEqual({ switched: false, warn: 'error', lastError: 'usage API timed out' })
    expect(outcome(done(1))).toEqual({ switched: false, warn: 'error', lastError: 'cswap auto failed' })
    expect(outcome(done(9))).toEqual({ switched: false, warn: 'error', lastError: 'cswap auto failed' })
    expect(outcome({ kind: 'missing' })).toEqual({ switched: false, warn: 'error', lastError: 'cswap not found' })
  })
  test('a check still running at its timeout is an error that says so', () => {
    expect(outcome({ kind: 'timeout' })).toEqual({ switched: false, warn: 'error', lastError: 'cswap auto timed out' })
  })
})

describe('toggle and tick', () => {
  const host = (env = { HOME: '/h' }) => fakeHost({ env, script: argv => (argv[1] === 'auto' ? { exitCode: 0, stdout: '' } : 'missing') })

  test('off by default; the switch is one file for every window', async () => {
    const { host: h, files } = host()
    expect(await readEnabled(h)).toBe(false)
    await writeEnabled(h, true)
    expect(JSON.parse(files.get(AUTO) ?? '{}')).toEqual({ enabled: true })
    expect(await readEnabled(h)).toBe(true)
    files.set(AUTO, 'garbage')
    expect(await readEnabled(h)).toBe(false)
  })

  test('auto off: no cswap run', async () => {
    const { host: h, calls } = host()
    expect(await tick(h, 'a', 0)).toEqual({ ran: false, switched: false })
    expect(calls.length).toBe(0)
  })

  test('auto on, another window leads: no cswap run', async () => {
    const { host: h, calls, files } = host()
    files.set(AUTO, '{"enabled":true}')
    files.set(LEADER, JSON.stringify({ owner: 'b', heartbeat: 0 }))
    expect((await tick(h, 'a', 60_000)).ran).toBe(false)
    expect(calls.length).toBe(0)
  })

  test('auto on and leading: one cswap auto --once, and the heartbeat is written', async () => {
    const { host: h, calls, files } = host()
    files.set(AUTO, '{"enabled":true}')
    expect(await tick(h, 'a', 5_000)).toEqual({ ran: true, switched: true })
    expect(calls.map(c => c.argv.slice(1))).toEqual([['auto', '--once', '--json']])
    expect(JSON.parse(files.get(LEADER) ?? '{}')).toEqual({ owner: 'a', heartbeat: 5_000 })
  })

  test('release hands the lead over at once, only when it is ours', async () => {
    const { host: h, files } = host()
    files.set(AUTO, '{"enabled":true}')
    files.set(LEADER, JSON.stringify({ owner: 'b', heartbeat: 1_000 }))
    await release(h, 'a')
    expect(JSON.parse(files.get(LEADER) ?? '{}')).toEqual({ owner: 'b', heartbeat: 1_000 })
    files.set(LEADER, JSON.stringify({ owner: 'a', heartbeat: 1_000 }))
    await release(h, 'a')
    expect((await tick(h, 'b', 2_000)).ran).toBe(true)
  })
})
