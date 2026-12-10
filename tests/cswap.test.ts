import { describe, expect, test } from 'claude-code/testing'

import { autoOnce, fetchList, runCswap, switchTo } from '../hooks/band/cswap'
import { fakeHost, type Reply } from './fixtures/host'
import { LIST } from './fixtures/list'

const ENV = { HOME: '/home/u' }
const FALLBACK = '/home/u/.local/bin/cswap'
// Only the executables in `works` start; each prints `reply`.
const only = (works: string[], reply: Reply = { exitCode: 0, stdout: LIST }) => (argv: readonly string[]) =>
  works.includes(argv[0] ?? '') ? reply : ('missing' as const)

// The runner remembers which executable worked, so these run in order and each says what it starts from.
describe('runCswap', () => {
  test('neither cswap on PATH nor ~/.local/bin/cswap: missing', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: only([]) })
    expect(await runCswap(host, ['list', '--json'])).toEqual({ kind: 'missing' })
    expect(calls.map(c => c.argv[0])).toEqual(['cswap', FALLBACK])
    expect(await fetchList(host)).toEqual({ kind: 'missing' })
  })

  test('falls back to ~/.local/bin/cswap when cswap is not on PATH, every call with a 15 s timeout', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: only([FALLBACK]) })
    expect((await runCswap(host, ['status', '--json'])).kind).toBe('done')
    expect(calls.map(c => c.argv[0])).toEqual(['cswap', FALLBACK])
    expect(calls[1]?.argv.slice(1)).toEqual(['status', '--json'])
    expect(calls.every(c => c.timeoutMs === 15000)).toBe(true)
  })

  test('the executable that worked is tried first next time', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: only([FALLBACK]) })
    await runCswap(host, ['list', '--json'])
    expect(calls.map(c => c.argv[0])).toEqual([FALLBACK])
  })

  test('a remembered executable that stops working is forgotten', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: only(['cswap']) })
    expect((await runCswap(host, ['list', '--json'])).kind).toBe('done')
    expect(calls.map(c => c.argv[0])).toEqual([FALLBACK, 'cswap'])
  })
})

describe('commands', () => {
  test('switchTo sends the account number or the best strategy', async () => {
    const out = JSON.stringify({ switched: true, from: { email: 'a@x.com' }, to: { email: 'b@x.com' } })
    const { host, calls } = fakeHost({ env: ENV, script: only(['cswap'], { exitCode: 0, stdout: out }) })
    expect(await switchTo(host, 'best')).toEqual({ ok: true, switched: true, from: 'a', to: 'b' })
    expect(await switchTo(host, 2)).toEqual({ ok: true, switched: true, from: 'a', to: 'b' })
    expect(calls.map(c => c.argv.slice(1))).toEqual([
      ['switch', '--strategy', 'best', '--json'],
      ['switch', '2', '--json'],
    ])
  })

  test('switchTo reports a missing cswap', async () => {
    const { host } = fakeHost({ env: ENV, script: only([]) })
    expect(await switchTo(host, 1)).toEqual({ ok: false, message: 'cswap not found' })
  })

  test('autoOnce runs one check', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: only(['cswap'], { exitCode: 2, stdout: '' }) })
    expect(await autoOnce(host)).toEqual({ kind: 'done', exitCode: 2, stdout: '', stderr: '' })
    expect(calls.at(-1)?.argv.slice(1)).toEqual(['auto', '--once', '--json'])
  })

  test('a failing list with an error payload becomes an error state', async () => {
    const reply = { exitCode: 1, stdout: '{"schemaVersion":1,"error":{"message":"no accounts file"}}' }
    const { host } = fakeHost({ env: ENV, script: only(['cswap'], reply) })
    expect(await fetchList(host)).toEqual({ kind: 'error', message: 'no accounts file' })
  })
})

describe('timeouts', () => {
  test('a cswap still running at its timeout is not reported missing, and is not run a second time', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: () => 'timeout' })
    expect(await runCswap(host, ['switch', '2', '--json'])).toEqual({ kind: 'timeout' })
    expect(calls.length).toBe(1)
  })

  test('a timed-out list or switch says it timed out', async () => {
    const { host } = fakeHost({ env: ENV, script: () => 'timeout' })
    expect(await fetchList(host)).toEqual({ kind: 'error', message: 'cswap timed out' })
    expect(await switchTo(host, 2)).toEqual({ ok: false, message: 'cswap timed out' })
  })

  test('switch and auto get two minutes and fifty seconds; list keeps 15 s', async () => {
    const { host, calls } = fakeHost({ env: ENV, script: () => ({ exitCode: 0, stdout: LIST }) })
    await fetchList(host)
    await switchTo(host, 2)
    await autoOnce(host)
    expect(calls.map(c => [c.argv[1], c.timeoutMs])).toEqual([
      ['list', 15000],
      ['switch', 120000],
      ['auto', 50000],
    ])
  })
})
