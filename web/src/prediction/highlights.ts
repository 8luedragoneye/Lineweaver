import type { Piece, Track } from '../types/piece'
import type { PredictionConfig } from '../types/predictionConfig'
import { predictionInputs } from './musicalInputs'
import { goodNotes, scoreCandidates } from './scorer'

function findTrack(piece: Piece, lineId: string): Track | undefined {
  return piece.tracks.find((track) => track.id === lineId)
}

/** Answer 50: a muted selected line, or a selected line left out by solo, shows no highlights. */
export function selectedLineShowsHighlights(piece: Piece, targetLineId: string): boolean {
  const track = findTrack(piece, targetLineId)
  if (!track) return false
  if (track.muted) return false
  const anySolo = piece.tracks.some((entry) => entry.solo)
  if (anySolo && !track.solo) return false
  return true
}

/**
 * Zero remaining pitches and no override yields no highlights at that position.
 * An override still follows the later Mode B no-note rule, which already leaves
 * Mode B with no evaluation position.
 */
function positionAllowsHighlights(
  completeSilence: boolean,
  override: number[] | null,
): boolean {
  return !(completeSilence && override === null)
}

/**
 * Good pitches for the selected line, using the saved prediction config and
 * the existing scorer. Mode A groups every considered position and highlights
 * the union of good pitches. Mode B uses only Latest. Neither mode reads the
 * playhead.
 */
export function highlightPitches(
  piece: Piece,
  targetLineId: string,
  config: PredictionConfig,
): number[] {
  if (!targetLineId || !selectedLineShowsHighlights(piece, targetLineId)) return []

  const set = predictionInputs(piece, targetLineId, config)
  if (set.inputs.length === 0) return []

  const pitches = new Set<number>()
  for (const inputs of set.inputs) {
    if (!positionAllowsHighlights(inputs.completeSilence, inputs.override)) continue
    const ranked = scoreCandidates(inputs, config.weights)
    for (const entry of goodNotes(ranked)) {
      pitches.add(entry.pitch)
    }
  }
  return [...pitches].sort((a, b) => a - b)
}
