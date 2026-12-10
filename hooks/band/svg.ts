import type { Tone } from './types'

// The editor and the desktop draw an Svg as an image, so it cannot take theme colors:
// these are close to VS Code's default charts.blue / charts.yellow / errorForeground, on a neutral track.
const FILL: Readonly<Record<Tone, string>> = { suggestion: '#3794ff', warning: '#cca700', error: '#f14c4c' }
const TRACK = '#3c3c3c'
const HEIGHT = 4

export function barSvg(pct: number | null, tone: Tone, width: number): string {
  const share = Math.min(100, Math.max(0, pct ?? 0)) / 100
  const filled = Math.round(share * width * 10) / 10
  const bar = filled > 0 ? `<rect width="${filled}" height="${HEIGHT}" rx="2" fill="${FILL[tone]}"/>` : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">` +
    `<rect width="${width}" height="${HEIGHT}" rx="2" fill="${TRACK}"/>${bar}</svg>`
  )
}

// A usage ring (VS Code and the desktop), with no text in it: an image takes no theme colours, so the figures
// beside it are Text, which does. The ring's colours (the tone over a translucent grey track) read on a light
// theme and a dark one alike.
export type Ring = { pct: number | null; tone: Tone }

const R = 13
const STROKE = 4
export const RING_SIZE = 2 * R + STROKE
const CIRCUMFERENCE = 2 * Math.PI * R

export function ringSvg(r: Ring): { svg: string; width: number } {
  const c = RING_SIZE / 2
  const share = Math.min(100, Math.max(0, r.pct ?? 0)) / 100
  const arc = Math.round(share * CIRCUMFERENCE * 10) / 10
  const track = `<circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke="#808080" stroke-opacity="0.28" stroke-width="${STROKE}"/>`
  const fill =
    arc > 0
      ? `<circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke="${FILL[r.tone]}" stroke-width="${STROKE}" stroke-linecap="round" stroke-dasharray="${arc} ${Math.round(CIRCUMFERENCE * 10) / 10}" transform="rotate(-90 ${c} ${c})"/>`
      : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${RING_SIZE}" height="${RING_SIZE}" viewBox="0 0 ${RING_SIZE} ${RING_SIZE}">${track}${fill}</svg>`
  return { svg, width: RING_SIZE }
}

// A flat status dot: before the account dropdown green, yellow near a limit, red when limited;
// before the Auto button green when on, grey ('off') when off.
const DOT_FILL: Readonly<Record<Tone | 'off', string>> = { suggestion: '#57ab5a', warning: '#cca700', error: '#f14c4c', off: '#6e6e6e' }
export const DOT_SIZE = 10
export function dotSvg(tone: Tone | 'off'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${DOT_SIZE}" height="${DOT_SIZE}" viewBox="0 0 ${DOT_SIZE} ${DOT_SIZE}"><circle cx="5" cy="5" r="4" fill="${DOT_FILL[tone]}"/></svg>`
}

// An empty image a few pixels high: a gap finer than the whole line a Box's spacing gives downward.
export const GAP_HEIGHT = 6
export const GAP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="${GAP_HEIGHT}" viewBox="0 0 1 ${GAP_HEIGHT}"></svg>`
