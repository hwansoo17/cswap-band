import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'

import { parseList } from '../hooks/band/parse'
import type { Account, CswapState } from '../hooks/band/types'
import { autoLabel, barSvg, bandView, ringSvg, type Actions, type BandState } from '../hooks/band/view'
import { BAND } from './fixtures/band'
import { LIST } from './fixtures/list'

// 4h 36m before account 1's 5h reset (13:30 UTC).
const NOW = Date.UTC(2026, 11, 9, 8, 54)
const parsed = parseList(LIST, NOW)
if (parsed.kind !== 'ok') throw new Error('fixture')
// Account 1 active at 41% / 21%; account 2 limited until 15:00 UTC.
const ACCOUNTS: Account[] = parsed.accounts.map(a =>
  a.number === 1 ? { ...a, active: true } : { ...a, active: false, fiveHour: { pct: 100, resetsAt: '2026-12-09T15:00:00Z' }, usableAt: '2026-12-09T15:00:00Z' },
)
const ok = (accounts: Account[] = ACCOUNTS): CswapState => ({ kind: 'ok', accounts, fetchedAt: NOW })
const STATE: BandState = {
  cswap: ok(),
  expanded: false,
  auto: { enabled: false },
  costs: { today: { 'alice@example.com': 12.4, 'team@example.com': 3.15 }, week: { 'alice@example.com': 61.08 } },
  busy: false,
}

// The band drawn by the test's own render hook: mounting with hasSurvey makes the plugin's band step aside.
function draw(on: On, state: BandState, picked: (number | string)[] = []) {
  const actions: Actions = {
    toggleList: () => {}, pick: n => void picked.push(n), best: () => void picked.push('best'), refresh: () => {},
    toggleAuto: () => void picked.push('auto'), showError: () => void picked.push('error'),
  }
  on('ui.render', ($, e) => bandView($.ui.resolve(e), state, actions, e.surface, 100, NOW))
  return picked
}
const SURVEY = { ...BAND, props: { ...BAND.props, hasSurvey: true } }
// The whole band's text, the outermost Box's: names sit in Buttons as strings, not Text, so read it all at once.
type Mounted = { drawn: () => Promise<unknown>; find: (q: object) => Promise<{ text?: string; props?: Record<string, unknown> } | undefined>; findAll: (q: object) => Promise<{ props: Record<string, unknown> }[]> }
const has = async (ui: Mounted, re: RegExp) => re.test((await ui.find({ type: 'Box' }))?.text ?? '')

describe('band view', () => {
  test('quiet line on the terminal: account, bars, today, auto', async ($, on) => {
    mock.clock(on, { now: NOW })
    draw(on, STATE)
    for (const surface of ['terminal'] as const) {
      const ui = await $.ui.mount({ plugin: 'cswap-band', surface, ...SURVEY })
      for (const key of ['account', 'cost', 'auto', 'bar-5h', 'bar-7d']) expect(await ui.find({ key })).toBeDefined()
      expect((await ui.find({ key: 'account' }))?.text).toBe('alice ▾')
      expect(await has(ui, /41%/)).toBe(true)
      expect(await has(ui, /4h 36m/)).toBe(true)
      expect(await has(ui, /\$12\.40 today/)).toBe(true)
      expect(await has(ui, /week|wk|Max 5x/)).toBe(false)
      expect((await ui.find({ key: 'auto' }))?.text).toBe('Auto off')
      for (const b of await ui.findAll({ type: 'Button' })) {
        expect(b.props.plain).toBe(true)
        expect(b.props.dimColor).toBe(true)
        expect(b.props.variant).toBeUndefined()
      }
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
      expect(await ui.find({ key: 'list' })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('the open list has a row per account; a limited one says when it is free', async ($, on) => {
    mock.clock(on, { now: NOW })
    const picked = draw(on, { ...STATE, expanded: true })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    expect(await ui.find({ key: 'row-1' })).toBeUndefined()
    expect((await ui.find({ key: 'row-2' }))?.text).toBe('Switch')
    expect(await has(ui, /✓ active/)).toBe(true)
    expect(await has(ui, /\$12\.40 · \$61\.08 wk/)).toBe(true)
    expect(await has(ui, /Max 5x/)).toBe(true)
    expect((await ui.find({ key: 'account' }))?.text).toBe('alice ▴')
    expect(await ui.find({ key: 'best' })).toBeDefined()
    expect(await ui.find({ key: 'refresh' })).toBeDefined()
    await ui.press({ key: 'row-2', plugin: 'test' } as never)
    expect(picked).toEqual([2])
    expect(await has(ui, /free (at|Dec)/)).toBe(true)
    expect(await has(ui, /\$3\.15/)).toBe(true)
    await ui.unmount()
  })

  test("each list row names its 5h figure and ends in one width, so the costs line up", async ($, on) => {
    mock.clock(on, { now: NOW })
    draw(on, { ...STATE, expanded: true })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    // The line's own 5h, then one per row.
    expect((await ui.findAll({ type: 'Text', text: /^5h$/ })).length).toBe(3)
    const ends = await Promise.all([1, 2].map(n => ui.find({ key: `end-${n}` })))
    expect(ends.map(e => e?.props?.width)).toEqual([8, 8])
    expect(ends[0]?.text).toBe('✓ active')
    expect(ends[1]?.text).toBe('Switch')
    await ui.unmount()
  })

  test('names and plans sit in columns of one width, so the bars line up', async ($, on) => {
    mock.clock(on, { now: NOW })
    draw(on, { ...STATE, expanded: true, cswap: ok([ACCOUNTS[0] as Account, { ...(ACCOUNTS[1] as Account), plan: undefined }]) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    const names = await Promise.all([1, 2].map(n => ui.find({ key: `name-${n}` })))
    expect(names.map(n => n?.props?.width)).toEqual([5, 5])
    expect(names.map(n => n?.text)).toEqual(['alice', 'work'])
    const plans = await Promise.all([1, 2].map(n => ui.find({ key: `plan-${n}` })))
    expect(plans.map(p => p?.props?.width)).toEqual([6, 6])
    expect(plans[0]?.text).toBe('Max 5x')
    await ui.unmount()
  })

  test('one account: the list says how to add another', async ($, on) => {
    mock.clock(on, { now: NOW })
    draw(on, { ...STATE, expanded: true, cswap: ok(ACCOUNTS.slice(0, 1)) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    expect(await has(ui, /Add another: cswap login/)).toBe(true)
    await ui.unmount()
  })

  test('an account to sign in again, and one held out of auto', async ($, on) => {
    mock.clock(on, { now: NOW })
    const accounts = [ACCOUNTS[0] as Account, { ...(ACCOUNTS[1] as Account), usableAt: undefined, status: 'relogin_required', disabled: true }]
    draw(on, { ...STATE, expanded: true, cswap: ok(accounts) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    expect(await has(ui, /Sign in again · cswap login 2/)).toBe(true)
    expect(await has(ui, /excluded from auto/)).toBe(true)
    await ui.unmount()
  })

  test('single-line states: cswap missing, no accounts, an error', async ($, on) => {
    mock.clock(on, { now: NOW })
    const cases: [CswapState, RegExp][] = [
      [{ kind: 'missing' }, /^cswap not found · uv tool install claude-swap$/],
      [ok([]), /^No accounts · run cswap add$/],
      [{ kind: 'error', message: 'boom' }, /^cswap: boom$/],
      [{ kind: 'loading' }, /loading/],
    ]
    let state: BandState = STATE
    on('ui.render', ($, e) => bandView($.ui.resolve(e), state, {} as Actions, e.surface, 100, NOW))
    for (const [cswap, re] of cases) {
      state = { ...STATE, cswap }
      const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...SURVEY })
      expect(await ui.find({ key: 'notice' })).toBeDefined()
      expect(await has(ui, re)).toBe(true)
      expect(await ui.find({ key: 'bar-5h' })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('a window the account lacks is left out; an unknown percent is ?', async ($, on) => {
    mock.clock(on, { now: NOW })
    const a = ACCOUNTS[0] as Account
    draw(on, { ...STATE, cswap: ok([{ ...a, fiveHour: undefined, sevenDay: { pct: null } }]) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    expect(await ui.find({ key: 'bar-5h' })).toBeUndefined()
    expect(await ui.find({ key: 'bar-7d' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^\?$/ })).toBeDefined()
    expect(await has(ui, /NaN/)).toBe(false)
    await ui.unmount()
  })

  test('stale usage says how old it is', async ($, on) => {
    mock.clock(on, { now: NOW })
    const a = ACCOUNTS[0] as Account
    draw(on, { ...STATE, cswap: ok([{ ...a, stale: true, ageSeconds: 360 }]) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    expect(await has(ui, /6m ago/)).toBe(true)
    await ui.unmount()
  })

  test('auto with nowhere to go warns next to the switch', async ($, on) => {
    mock.clock(on, { now: NOW })
    draw(on, { ...STATE, auto: { enabled: true, warn: 'no-target' } })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'terminal', ...SURVEY })
    expect(await ui.find({ key: 'auto-warn' })).toBeDefined()
    expect(await has(ui, /⚠ no account to switch to/)).toBe(true)
    await ui.unmount()
  })
})

describe('barSvg', () => {
  test('draws the filled part to scale', () => {
    const svg = barSvg(41, 'suggestion', 64)
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('width="26.2"')
    expect(svg).toContain('height="4"')
    expect(barSvg(null, 'suggestion', 64)).not.toContain('NaN')
    expect(barSvg(250, 'error', 64)).toContain('width="64"')
  })
})

// The keys of the Selects drawn anywhere under the element keyed `key`, in drawing order.
function selectsInside(tree: unknown, key: string): string[] {
  const found: string[] = []
  const walk = (n: unknown, inside: boolean): void => {
    if (Array.isArray(n)) return n.forEach(c => walk(c, inside))
    if (typeof n !== 'object' || n === null) return
    const o = n as { type?: unknown; key?: unknown; props?: { key?: unknown } }
    const k = o.props?.key ?? o.key
    if (inside && o.type === 'Select' && typeof k === 'string') found.push(k)
    for (const v of Object.values(o)) walk(v, inside || k === key)
  }
  walk(tree, false)
  return found
}
// The elements inside a keyed element, in drawing order.
type Drawn = { type?: unknown; key?: unknown; props?: { key?: unknown; source?: unknown; height?: unknown } }
function nodesInside(tree: unknown, key: string): Drawn[] {
  const found: Drawn[] = []
  const walk = (n: unknown, inside: boolean): void => {
    if (Array.isArray(n)) return n.forEach(c => walk(c, inside))
    if (typeof n !== 'object' || n === null) return
    const o = n as Drawn
    const k = o.props?.key ?? o.key
    if (inside && typeof o.type === 'string') found.push(o)
    for (const v of Object.values(o)) walk(v, inside || k === key)
  }
  walk(tree, false)
  return found
}
// Keys (or, for unkeyed elements, types) inside a keyed element, in drawing order.
const orderInside = (tree: unknown, key: string) =>
  nodesInside(tree, key).map(o => {
    const k = o.props?.key ?? o.key
    return typeof k === 'string' ? k : String(o.type)
  })
// The left block: the account dropdown, a few pixels of empty image, then Auto's row: its dot, then the button.
async function leftBlock(ui: Mounted) {
  const drawn = await ui.drawn()
  const pair = orderInside(drawn, 'pair')
  const row = orderInside(drawn, 'auto-row')
  const spacer = nodesInside(drawn, 'pair').find(o => o.type === 'Svg')
  const dots = nodesInside(drawn, 'auto-row').filter(o => o.type === 'Svg' && o.props?.height === 10)
  return {
    dropdownOverRow: pair.indexOf('account') === 0 && pair.indexOf('Svg') === 1 && pair.indexOf('auto-row') === 2,
    thinGap: Number(spacer?.props?.height) <= 8,
    dotBeforeButton: row.indexOf('Svg') === 0 && row.indexOf('auto') === 1,
    dots: dots.length,
    dot: String(dots[0]?.props?.source ?? ''),
  }
}
// The Auto button's label: 'Auto' between equal runs of em spaces, wide enough that the dropdown stretches to it.
const padOf = (label: string | undefined) => {
  const m = /^(\u2003*)Auto(\u2003*)$/.exec(label ?? '')
  return m === null ? -1 : m[1]?.length === m[2]?.length ? (m[1]?.length ?? -1) : -1
}
// The figures image (rings and today's cost), 52 high; the dots are small images of their own.
// The ring images (no text in them: an image cannot follow the theme), in drawing order.
type SvgFound = { props?: { source?: unknown; height?: unknown } }
const ringsOf = async (ui: Mounted) =>
  ((await ui.findAll({ type: 'Svg' })) as SvgFound[]).map(s => String(s.props?.source ?? '')).filter(s => s.includes('stroke-width'))
type Option = { value: string; label?: string }
const optionsOf = async (ui: Mounted, key: string) => ((await ui.find({ key }))?.props?.options ?? []) as Option[]

describe('card band (VS Code and desktop)', () => {
  test("one card: Auto's dot beside the account dropdown over the Auto button, then the rings and today's cost", async ($, on) => {
    mock.clock(on, { now: NOW })
    draw(on, STATE)
    for (const surface of ['vscode', 'desktop'] as const) {
      const ui = await $.ui.mount({ plugin: 'cswap-band', surface, ...SURVEY })
      const card = await ui.find({ key: 'card' })
      // Claude's own frame ("From the cswap-band plugin") is the card: no second border or fill inside it.
      expect(card?.props?.borderStyle).toBeUndefined()
      expect(card?.props?.backgroundColor).toBeUndefined()
      expect(selectsInside(await ui.drawn(), 'card')).toEqual(['account'])
      // The figures are theme-coloured Text beside two text-free ring images, so a light theme reads them too.
      const rings = await ringsOf(ui)
      expect(rings).toHaveLength(2)
      for (const r of rings) expect(r).not.toContain('<text')
      expect(rings[0]).toContain('#3794ff')
      for (const bit of [/41%/, /5h · 4h 36m/, /21%/, /\$12\.40/, /today/]) expect(await has(ui, bit)).toBe(true)
      for (const key of ['fig-5h', 'fig-7d', 'fig-today']) {
        const texts = nodesInside(await ui.drawn(), key).filter(o => o.type === 'Text') as { props?: Record<string, unknown> }[]
        expect(texts[0]?.props?.bold).toBe(true)
        expect(texts[0]?.props?.color).toBeUndefined()
        expect(texts[1]?.props?.dimColor).toBe(true)
      }
      const order = orderInside(await ui.drawn(), 'card')
      expect(order.indexOf('account-col')).toBeGreaterThan(-1)
      expect(order.indexOf('account-col')).toBeLessThan(order.indexOf('Svg'))
      // Left: the dropdown over Auto's row (its dot, then the button), parted by a few pixels; their left edges meet.
      // The button cannot stretch (VS Code pins it to its text), so its label carries em spaces and the dropdown,
      // which does stretch, takes the row's width.
      const left = await leftBlock(ui)
      expect(left.dropdownOverRow).toBe(true)
      expect(left.thinGap).toBe(true)
      expect(left.dotBeforeButton).toBe(true)
      expect(left.dots).toBe(1)
      expect(left.dot).toContain('#6e6e6e')
      expect((await ui.find({ key: 'pair' }))?.props?.alignItems).toBe('stretch')
      expect(padOf((await ui.find({ key: 'auto' }))?.text)).toBeGreaterThan(0)
      expect(await has(ui, /Max 5x|Switch account/)).toBe(false)
      expect((await ui.find({ key: 'account' }))?.props?.value).toBe('1')
      const labels = (await optionsOf(ui, 'account')).map(o => o.label ?? '')
      expect(labels[0]).toBe('alice')
      expect(labels[1]).toMatch(/^work — free (at|Dec)/)
      expect(labels.at(-1)).toBe('Best available')
      const auto = await ui.find({ key: 'auto' })
      expect(auto?.type).toBe('Button')
      expect(auto?.text?.trim()).toBe('Auto')
      expect(auto?.props?.plain).toBe(true)
      expect(auto?.props?.dimColor).toBe(true)
      expect(await ui.find({ key: 'auto-warn' })).toBeUndefined()
      expect(await ui.find({ key: 'bar-5h' })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('the account dropdown: another account switches, best asks for the best, the active one does nothing', async ($, on) => {
    mock.clock(on, { now: NOW })
    const picked = draw(on, STATE)
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...SURVEY })
    for (const value of ['2', 'best', '1']) await ui.select({ key: 'account', value, plugin: 'test' } as never)
    expect(picked).toEqual([2, 'best'])
    await ui.unmount()
  })

  test('the Auto button toggles; on, the same outlined button and the dot turns green', async ($, on) => {
    mock.clock(on, { now: NOW })
    const picked = draw(on, { ...STATE, auto: { enabled: true } })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...SURVEY })
    const auto = await ui.find({ key: 'auto' })
    expect(auto?.text?.trim()).toBe('Auto')
    expect(auto?.props?.plain).toBe(true)
    expect(auto?.props?.dimColor).toBe(true)
    const left = await leftBlock(ui)
    expect(left.dot).toContain('#57ab5a')
    expect(left.dot).not.toContain('#6e6e6e')
    await ui.press({ key: 'auto', plugin: 'test' } as never)
    expect(picked).toEqual(['auto'])
    await ui.unmount()
  })

  test('a warning puts a ⚠ button beside Auto that shows the last error', async ($, on) => {
    mock.clock(on, { now: NOW })
    const picked = draw(on, { ...STATE, auto: { enabled: true, warn: 'error', lastError: 'boom' } })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...SURVEY })
    expect((await ui.find({ key: 'auto-warn' }))?.text).toBe('⚠')
    await ui.press({ key: 'auto-warn', plugin: 'test' } as never)
    expect(picked).toEqual(['error'])
    await ui.unmount()
  })

  test('one account: the dropdown says how to add another; while switching it reads Switching…', async ($, on) => {
    mock.clock(on, { now: NOW })
    const picked = draw(on, { ...STATE, busy: true, cswap: ok(ACCOUNTS.slice(0, 1)) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...SURVEY })
    expect((await optionsOf(ui, 'account')).map(o => o.label)).toEqual(['Switching…', 'alice', 'Add another: cswap login', 'Best available'])
    expect((await ui.find({ key: 'account' }))?.props?.value).toBe('busy')
    for (const value of ['add', 'busy']) await ui.select({ key: 'account', value, plugin: 'test' } as never)
    expect(picked).toEqual([])
    await ui.unmount()
  })

  test('an account to sign in again says so in the dropdown; stale usage says how old it is', async ($, on) => {
    mock.clock(on, { now: NOW })
    const accounts = [{ ...(ACCOUNTS[0] as Account), stale: true, ageSeconds: 360 }, { ...(ACCOUNTS[1] as Account), usableAt: undefined, status: 'relogin_required' }]
    draw(on, { ...STATE, cswap: ok(accounts) })
    const ui = await $.ui.mount({ plugin: 'cswap-band', surface: 'vscode', ...SURVEY })
    expect((await optionsOf(ui, 'account'))[1]?.label).toBe('work — sign in again')
    // Stale usage: the rings say how old their figures are, in place of the time to reset.
    expect(await has(ui, /5h · 6m old/)).toBe(true)
    expect(await has(ui, /7d · 6m old/)).toBe(true)
    await ui.unmount()
  })
})

describe('ringSvg', () => {
  test('a ring alone, coloured by tone, no text, no NaN', () => {
    const { svg, width } = ringSvg({ pct: 85, tone: 'warning' })
    expect(svg).toContain('#cca700')
    expect(svg).not.toContain('<text')
    expect(svg).not.toContain('NaN')
    expect(svg).toContain(`width="${width}"`)
  })
  test('an unknown percent draws the track alone', () => {
    const { svg } = ringSvg({ pct: null, tone: 'error' })
    expect((svg.match(/<circle/g) ?? []).length).toBe(1)
    expect(svg).not.toContain('NaN')
  })
})

describe('autoLabel', () => {
  test('Auto between equal runs of em spaces, at least one each side', () => {
    expect(padOf(autoLabel(['a']))).toBeGreaterThanOrEqual(1)
  })
  test('longer dropdown labels widen it, so the dropdown never outgrows the row', () => {
    const short = padOf(autoLabel(['alice', 'work — 41%', 'Best available']))
    const long = padOf(autoLabel(['alice', 'bob — free at Dec 12 22:30', 'Best available']))
    expect(short).toBeGreaterThanOrEqual(1)
    expect(long).toBeGreaterThan(short)
  })
})
