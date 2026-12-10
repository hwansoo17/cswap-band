import type { EngineInterface } from 'claude-code'

import { cellWidth, countdown, freeAt, money, needsLogin, tone } from './format'
import { barSvg, dotSvg, DOT_SIZE, GAP_HEIGHT, GAP_SVG, RING_SIZE, ringSvg } from './svg'
import type { Account, BandState, Tone, Win } from './types'

export { barSvg, ringSvg }

export type { BandState }
export type Actions = {
  toggleList(): void
  pick(n: number): void
  best(): void
  refresh(): void
  toggleAuto(): void
  showError(): void
}
export type Elements = ReturnType<EngineInterface['ui']['resolve']>

const BAR_WIDTH = 64
const pctText = (w: Win) => (w.pct === null ? '?' : `${Math.round(w.pct)}%`)
const limited = (a: Account) => a.usableAt !== undefined || [a.fiveHour, a.sevenDay].some(w => (w?.pct ?? 0) >= 100)

// The worst of the account's windows: what its status dot says.
function worst(a: Account): Tone {
  if (limited(a)) return 'error'
  const tones = [a.fiveHour, a.sevenDay].filter((w): w is Win => w !== undefined).map(w => tone(w.pct, false))
  return tones.includes('error') ? 'error' : tones.includes('warning') ? 'warning' : 'suggestion'
}
const DOT: Readonly<Record<Tone, string>> = { suggestion: 'success', warning: 'warning', error: 'error' }

// The Auto button's label. VS Code pins a Button to its text's width (align-self: flex-start), while a Select
// stretches to its column. So the label carries em spaces (one font size wide each) until the row it sits in
// (dot, gap, button) outgrows the dropdown's own width, and the dropdown stretches to the row: both end level.
// In ems, with room to spare: the dropdown ≈ 0.62 per character of its longest label + 2.4 (padding, chevron);
// the row ≈ 5 (dot, gap, padding, 'Auto') + 2 per em space a side.
const EM_SPACE = '\u2003'
export function autoLabel(dropdownLabels: readonly string[]): string {
  const longest = Math.max(0, ...dropdownLabels.map(l => l.length))
  const pad = EM_SPACE.repeat(Math.max(1, Math.ceil((0.62 * longest - 2.2) / 2)))
  return `${pad}Auto${pad}`
}

export function bandView(ui: Elements, s: BandState, a: Actions, surface: string, columns: number, now: number): JSX.Element {
  const { Box, Text, Button } = ui
  // The terminal's element set has no Svg; the others draw images.
  const Svg = 'Svg' in ui ? ui.Svg : undefined
  const terminal = surface === 'terminal'
  const width = terminal ? columns : undefined

  const notice = (text: string) => (
    <Box key="notice" flexDirection="row" width={width}>
      <Text dimColor wrap="truncate-end">
        {text}
      </Text>
    </Box>
  )
  if (s.cswap.kind === 'missing') return notice('cswap not found · uv tool install claude-swap')
  if (s.cswap.kind === 'error') return notice(`cswap: ${s.cswap.message}`)
  if (s.cswap.kind === 'loading') return notice('cswap-band · loading…')
  const accounts = s.cswap.accounts
  if (accounts.length === 0) return notice('No accounts · run cswap add')
  const active = accounts.find(x => x.active) ?? accounts[0]
  if (active === undefined) return notice('No accounts · run cswap add')

  // VS Code and the desktop: the account as an image card, the controls as two native dropdowns beside it.
  if (Svg !== undefined && !terminal) {
    // Stale usage: each ring says how old its figure is, in place of the time to reset.
    const old = active.stale && active.ageSeconds !== undefined ? `${Math.round(active.ageSeconds / 60)}m old` : undefined
    // A figure: a value over a dim label, both theme-coloured Text, after a ring image when it has one.
    const figure = (key: string, value: string, label: string, ring?: { svg: string; alt: string }) => (
      <Box key={key} flexDirection="row" alignItems="center" gap={1}>
        {ring !== undefined && <Svg source={ring.svg} alt={ring.alt} width={RING_SIZE} height={RING_SIZE} />}
        <Box flexDirection="column">
          <Text bold>{value}</Text>
          <Text dimColor size="caption">
            {label}
          </Text>
        </Box>
      </Box>
    )
    const windowFigure = (label: '5h' | '7d', w: Win | undefined) =>
      w === undefined
        ? null
        : figure(
            `fig-${label}`,
            pctText(w),
            old !== undefined ? `${label} · ${old}` : w.resetsAt === undefined ? label : `${label} · ${countdown(w.resetsAt, now)}`,
            { svg: ringSvg({ pct: w.pct, tone: tone(w.pct, (w.pct ?? 0) >= 100) }).svg, alt: `${label} ${pctText(w)}` },
          )
    const today = money(s.costs.today[active.email] ?? 0)

    const note = (x: Account) =>
      needsLogin(x.status) ? 'sign in again' : limited(x) ? (x.usableAt !== undefined ? freeAt(x.usableAt, now) : 'limited') : x.fiveHour !== undefined ? pctText(x.fiveHour) : ''
    // The dropdown shows the account in use (or Switching…, while a switch runs); picking another switches to it.
    const accountOptions = [
      ...(s.busy ? [{ value: 'busy', label: 'Switching…' }] : []),
      ...accounts.map(x => ({ value: String(x.number), label: x.active || note(x) === '' ? x.name : `${x.name} — ${note(x)}` })),
      ...(accounts.length === 1 ? [{ value: 'add', label: 'Add another: cswap login' }] : []),
      { value: 'best', label: 'Best available' },
    ]
    const onAccount = (v: string) => {
      if (v === 'best') return a.best()
      const n = Number(v)
      if (accounts.some(x => x.number === n && !x.active)) a.pick(n)
    }
    const { Select } = ui as Extract<Elements, { Svg: unknown }>
    // One card across the band: Claude's own frame ("From the cswap-band plugin") is the card, so this Box draws no
    // border or fill of its own (a second frame inside it looked doubled). On the left, the account dropdown over
    // the Auto button, the button led by a dot for Auto's state, green on and grey off (the button looks the same
    // either way; VS Code draws a Button's label alone). Then the rings and today's cost, their figures in Text.
    return (
      <Box key="card" flexDirection="row" alignItems="center" gap={2}>
        <Box key="account-col" flexDirection="row" alignItems="center" gap={1}>
          {/* The dropdown over Auto's row (its dot, then the button), parted by a few pixels of empty image; the
              column stretches the dropdown to the row (see autoLabel). */}
          <Box key="pair" flexDirection="column" alignItems="stretch">
            <Select key="account" options={accountOptions} value={s.busy ? 'busy' : String(active.number)} onSelect={onAccount} />
            <Svg source={GAP_SVG} alt="" width={1} height={GAP_HEIGHT} />
            <Box key="auto-row" flexDirection="row" alignItems="center" gap={1}>
              <Svg source={dotSvg(s.auto.enabled ? 'suggestion' : 'off')} alt={s.auto.enabled ? 'auto-switch on' : 'auto-switch off'} width={DOT_SIZE} height={DOT_SIZE} />
              <Button key="auto" plain dimColor label={autoLabel(accountOptions.map(o => o.label))} onPress={() => a.toggleAuto()} />
            </Box>
          </Box>
          {s.auto.warn !== undefined && <Button key="auto-warn" plain dimColor label="⚠" onPress={() => a.showError()} />}
        </Box>
        {windowFigure('5h', active.fiveHour)}
        {windowFigure('7d', active.sevenDay)}
        {figure('fig-today', today, 'today')}
      </Box>
    )
  }

  // A bar: Svg where the surface draws images, block glyphs in the terminal.
  const bar = (w: Win, cells: number, dim: boolean) => {
    const t = tone(w.pct, (w.pct ?? 0) >= 100)
    if (Svg !== undefined && !terminal) return <Svg source={barSvg(w.pct, t, BAR_WIDTH)} alt={pctText(w)} width={BAR_WIDTH} height={4} />
    const filled = Math.round((Math.min(100, Math.max(0, w.pct ?? 0)) / 100) * cells)
    return (
      <Text>
        <Text color={t} dimColor={dim}>
          {'█'.repeat(filled)}
        </Text>
        <Text dimColor>{'░'.repeat(cells - filled)}</Text>
      </Text>
    )
  }
  const cells = Math.max(6, Math.min(14, Math.floor(columns / 10)))

  const windowBlock = (key: string, label: string, w: Win | undefined, stale: boolean) =>
    w === undefined ? null : (
      <Box key={key} flexDirection="row" alignItems="center" gap={1}>
        <Text dimColor>{label}</Text>
        {bar(w, cells, stale)}
        <Text dimColor={stale} tabular>
          {pctText(w)}
        </Text>
        {w.resetsAt !== undefined && <Text dimColor>{countdown(w.resetsAt, now)}</Text>}
      </Box>
    )

  const cost = (x: Account) => money(s.costs.today[x.email] ?? 0)
  const warnText = s.auto.warn === 'no-target' ? '⚠ no account to switch to' : s.auto.warn === 'error' ? '⚠ auto-switch error' : undefined

  // Every Button is plain + dim: VS Code draws any other as a filled pill, and drops colour inside one.
  const line = (
    <Box flexDirection="row" alignItems="center" gap={2}>
      <Button key="account" plain dimColor label={`${active.name} ${s.expanded ? '▴' : '▾'}`} onPress={() => a.toggleList()} />
      {windowBlock('bar-5h', '5h', active.fiveHour, active.stale)}
      {windowBlock('bar-7d', '7d', active.sevenDay, active.stale)}
      {active.stale && active.ageSeconds !== undefined && <Text dimColor>{Math.round(active.ageSeconds / 60)}m ago</Text>}
      {s.busy && <Text dimColor>…</Text>}
      <Box flexGrow={1} />
      <Box key="cost" flexDirection="row">
        <Text dimColor tabular>
          {cost(active)} today
        </Text>
      </Box>
      {warnText !== undefined && <Button key="auto-warn" plain dimColor label={warnText} onPress={() => a.showError()} />}
      <Button key="auto" plain dimColor label={s.auto.enabled ? 'Auto on' : 'Auto off'} onPress={() => a.toggleAuto()} />
    </Box>
  )

  // The name and plan columns are as wide as the widest, so every row's bar starts in the same place.
  const nameWidth = Math.max(0, ...accounts.map(x => cellWidth(x.name)))
  const planWidth = Math.max(0, ...accounts.map(x => cellWidth(x.plan ?? '')))

  const listRow = (x: Account) => {
    const out = limited(x) || x.disabled || needsLogin(x.status)
    const note = [
      needsLogin(x.status) ? `Sign in again · cswap login ${x.number}` : '',
      limited(x) && x.usableAt !== undefined ? freeAt(x.usableAt, now) : '',
      x.disabled ? 'excluded from auto' : '',
    ]
      .filter(n => n !== '')
      .join(' · ')
    return (
      <Box key={`line-${x.number}`} flexDirection="row" alignItems="center" gap={1}>
        <Text color={DOT[worst(x)]}>●</Text>
        <Box key={`name-${x.number}`} width={nameWidth}>
          <Text dimColor={out}>{x.name}</Text>
        </Box>
        {planWidth > 0 && (
          <Box key={`plan-${x.number}`} width={planWidth}>
            <Text dimColor>{x.plan ?? ''}</Text>
          </Box>
        )}
        {x.fiveHour !== undefined && <Text dimColor>5h</Text>}
        {x.fiveHour !== undefined && bar(x.fiveHour, Math.max(4, cells - 4), out)}
        {x.fiveHour !== undefined && (
          <Text dimColor={out} tabular>
            {pctText(x.fiveHour)}
          </Text>
        )}
        {x.sevenDay !== undefined && <Text dimColor>· 7d {pctText(x.sevenDay)}</Text>}
        {note !== '' && <Text dimColor>· {note}</Text>}
        <Box flexGrow={1} />
        <Text dimColor tabular>
          {cost(x)} · {money(s.costs.week[x.email] ?? 0)} wk
        </Text>
        {/* One width for "✓ active" and "Switch", so every row's costs end in the same column. */}
        <Box key={`end-${x.number}`} width={8}>
          {x.active ? (
            <Text dimColor>✓ active</Text>
          ) : (
            <Button key={`row-${x.number}`} plain dimColor label="Switch" onPress={() => a.pick(x.number)} />
          )}
        </Box>
      </Box>
    )
  }

  // Built only when open: an element is checked as it is made, drawn or not.
  const list = () => (
    <Box key="list" flexDirection="column">
      {accounts.map(listRow)}
      {accounts.length === 1 && <Text dimColor>Add another: cswap login</Text>}
      <Box flexDirection="row" gap={2}>
        <Button key="best" plain dimColor label="Switch to best" onPress={() => a.best()} />
        <Button key="refresh" plain dimColor label="Refresh" onPress={() => a.refresh()} />
      </Box>
    </Box>
  )

  // Off the terminal a blank row above sets the band apart from whatever is drawn over it.
  return (
    <Box flexDirection="column" width={width} paddingTop={terminal ? 0 : 1} gap={terminal ? 0 : 1}>
      {line}
      {s.expanded && list()}
    </Box>
  )
}
