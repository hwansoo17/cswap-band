import type { Host } from './host'
import type { Costs } from './types'

// Per-account spend, email -> US dollars at API prices (Claude Code's own /cost estimate, not a bill).
export type { Costs }
export type Row = { ts: number; email: string; usd: number; session: string }

// What a session spent since the last reading. No baseline, or a cost that went down (/clear), counts nothing.
export function costDelta(last: number | undefined, now: number): { delta: number; base: number } {
  if (last === undefined || now < last) return { delta: 0, base: now }
  return { delta: now - last, base: now }
}

const pad = (n: number) => String(n).padStart(2, '0')
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// The local day six days before `day`: the first day of a week that ends today.
function weekStart(day: string): string {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return dayKey(new Date(y, m - 1, d - 6, 12).getTime())
}

function rows(text: string): Row[] {
  const out: Row[] = []
  for (const l of text.split('\n')) {
    if (l.trim() === '') continue
    try {
      const r = JSON.parse(l) as Partial<Row>
      if (typeof r.email === 'string' && typeof r.usd === 'number' && Number.isFinite(r.usd)) out.push(r as Row)
    } catch {
      // a torn or foreign line: skip it
    }
  }
  return out
}

export function sumCosts(files: readonly { day: string; text: string }[], today: string): Costs {
  const from = weekStart(today)
  const costs: Costs = { today: {}, week: {} }
  for (const f of files) {
    if (f.day < from || f.day > today) continue
    for (const r of rows(f.text)) {
      costs.week[r.email] = (costs.week[r.email] ?? 0) + r.usd
      if (f.day === today) costs.today[r.email] = (costs.today[r.email] ?? 0) + r.usd
    }
  }
  return costs
}

export async function dataDir($: Host): Promise<string> {
  const xdg = await $.env.get('XDG_CONFIG_HOME')
  if (xdg !== undefined && xdg !== '') return `${xdg}/cswap-band`
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')) ?? '.'
  return `${home}/.config/cswap-band`
}

async function ledgerDir($: Host): Promise<string> {
  return `${await dataDir($)}/ledger`
}
const safe = (session: string) => session.replace(/[^A-Za-z0-9_-]/g, '_')
const FILE = /^(\d{4}-\d{2}-\d{2})\..+\.jsonl$/

// fs has no append and sessions write at once, so each session keeps its own file per day and rewrites it whole.
export async function record($: Host, row: Row): Promise<void> {
  const file = `${await ledgerDir($)}/${dayKey(row.ts)}.${safe(row.session)}.jsonl`
  const before = await $.fs.read(file).catch(() => '')
  await $.fs.write(file, `${before}${JSON.stringify(row)}\n`)
}

export async function readCosts($: Host, now: number): Promise<Costs> {
  const dir = await ledgerDir($)
  const today = dayKey(now)
  const from = weekStart(today)
  const entries = await $.fs.list(dir).catch(() => [])
  const files = await Promise.all(
    entries
      .filter(e => e.kind === 'file')
      .map(e => ({ name: e.name, day: FILE.exec(e.name)?.[1] }))
      .filter((e): e is { name: string; day: string } => e.day !== undefined && e.day >= from && e.day <= today)
      .map(async e => ({ day: e.day, text: await $.fs.read(`${dir}/${e.name}`).catch(() => '') })),
  )
  return sumCosts(files, today)
}
