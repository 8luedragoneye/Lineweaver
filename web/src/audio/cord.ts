export type Cord = { start: number; end: number }

/** Shortest cord, in beats. Matches the piano-roll grid. */
export const MIN_CORD_BEATS = 0.25

export function quantizeBeat(value: number): number {
  const snapped = Math.round(value / MIN_CORD_BEATS) * MIN_CORD_BEATS
  return Math.round(snapped * 1000) / 1000
}

/** Keep a cord inside the piece. A span shorter than the grid is no cord. */
export function normalizeCord(cord: Cord | null, lengthBeats: number): Cord | null {
  if (!cord || lengthBeats <= 0) return null
  const start = Math.max(0, Math.min(quantizeBeat(Math.min(cord.start, cord.end)), lengthBeats))
  const end = Math.max(0, Math.min(quantizeBeat(Math.max(cord.start, cord.end)), lengthBeats))
  if (end - start < MIN_CORD_BEATS - 1e-6) return null
  return { start, end }
}

export function sameCord(a: Cord | null, b: Cord | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.start === b.start && a.end === b.end
}

export function formatBeat(n: number): string {
  return String(Math.round(n * 1000) / 1000)
}
