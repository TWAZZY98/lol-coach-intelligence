import type { ClusterResult } from '@/api/types'

type Point = ClusterResult['points'][number]
export interface Placed extends Point { left: number; top: number; label: 'right' | 'left' | 'above' | 'below' | null }

const PAD_X = 28
const PAD_Y = 34
const CHAR = 6.8
const GAP = 11

type Box = [x1: number, y1: number, x2: number, y2: number]
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

/** Pixel positions with one common scale for both axes, and a label side that does not cover anything (or none). */
export function placeTeams(points: Point[], width: number, height: number): Placed[] {
  if (!points.length) return []
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const scale = Math.min((width - 2 * PAD_X) / (maxX - minX || 1), (height - 2 * PAD_Y) / (maxY - minY || 1))
  const at = points.map((p) => ({
    left: width / 2 + (p.x - (minX + maxX) / 2) * scale,
    top: height / 2 - (p.y - (minY + maxY) / 2) * scale,
  }))
  const taken: Box[] = at.map(({ left, top }) => [left - 7, top - 7, left + 7, top + 7])
  return points.map((point, i) => {
    const { left, top } = at[i]!
    const long = point.team_name.length * CHAR
    const options = [
      ['right', [left + GAP, top - 8, left + GAP + long, top + 8]],
      ['left', [left - GAP - long, top - 8, left - GAP, top + 8]],
      ['above', [left - long / 2, top - 25, left + long / 2, top - 9]],
      ['below', [left - long / 2, top + 9, left + long / 2, top + 25]],
    ] as [NonNullable<Placed['label']>, Box][]
    const free = options.find(([, box]) => box[0] >= 0 && box[2] <= width && box[1] >= 0 && box[3] <= height && !taken.some((t) => overlaps(t, box)))
    if (free) taken.push(free[1])
    return { ...point, left, top, label: free?.[0] ?? null }
  })
}
