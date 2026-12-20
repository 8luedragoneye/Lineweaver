import type { Note, Piece, Track } from '../types/piece'
import {
  lineRangeFor,
  type LineRange,
  type PredictionConfig,
} from '../types/predictionConfig'

/** Suggestion positions sit on the 0.25-beat grid. */
export const PREDICTION_GRID = 0.25

const GRID_EPS = 1e-9

export interface SoundingPitch {
  pitch: number
  velocity: number
  trackId: string
  noteId: string
}

export interface ScorerInputs {
  targetLineId: string
  evaluationBeat: number
  inferredChord: number[]
  override: number[] | null
  currentChord: number[]
  soundingPitches: SoundingPitch[]
  previousTargetPitch: number | null
  previousPitchesByLine: Record<string, number | null>
  previousChord: number[] | null
  usableChord: boolean
  remainingPitchCount: number
  remainingPitchClasses: number[]
  completeSilence: boolean
  lineRanges: Record<string, LineRange>
  targetRange: LineRange
}

export interface ModeBPosition {
  latestBeat: number
  nextStartBeat: number
}

function roundBeat(beat: number): number {
  return Math.round(beat * 1000) / 1000
}

export function pitchClass(pitch: number): number {
  return ((pitch % 12) + 12) % 12
}

export function uniquePitchClasses(pitches: readonly number[]): number[] {
  return [...new Set(pitches.map(pitchClass))].sort((a, b) => a - b)
}

export function snapSuggestionBeat(beat: number): number {
  const snapped = Math.round(beat / PREDICTION_GRID) * PREDICTION_GRID
  return roundBeat(snapped)
}

export function gridDirectlyBefore(start: number): number {
  const steps = start / PREDICTION_GRID
  const nearest = Math.round(steps)
  if (Math.abs(steps - nearest) < GRID_EPS) return roundBeat(nearest * PREDICTION_GRID)
  return roundBeat(Math.floor(steps + GRID_EPS) * PREDICTION_GRID)
}

export function nextGridAfter(end: number): number {
  const steps = end / PREDICTION_GRID
  const nearest = Math.round(steps)
  if (Math.abs(steps - nearest) < GRID_EPS) return roundBeat((nearest + 1) * PREDICTION_GRID)
  return roundBeat(Math.ceil(steps - GRID_EPS) * PREDICTION_GRID)
}

/** Closed interval from answer 2: a note counts at its start and at its end. */
export function noteCoversBeat(note: Note, beat: number): boolean {
  return beat >= note.start && beat <= note.start + note.duration
}

function anySolo(piece: Piece): boolean {
  return piece.tracks.some((track) => track.solo)
}

function lineContributes(track: Track, soloActive: boolean): boolean {
  return soloActive ? track.solo : !track.muted
}

function findTrack(piece: Piece, lineId: string): Track | undefined {
  return piece.tracks.find((track) => track.id === lineId)
}

/**
 * Remaining pitches after mute/solo filtering and excluding the target line.
 * Duplicate MIDI pitches keep the louder velocity; equal velocities keep the
 * first note in track order, then note order.
 */
export function soundingPitchesAt(
  piece: Piece,
  beat: number,
  targetLineId: string,
): SoundingPitch[] {
  const soloActive = anySolo(piece)
  const kept = new Map<number, SoundingPitch & { trackIndex: number; noteIndex: number }>()

  piece.tracks.forEach((track, trackIndex) => {
    if (track.id === targetLineId) return
    if (!lineContributes(track, soloActive)) return
    track.notes.forEach((note, noteIndex) => {
      if (!noteCoversBeat(note, beat)) return
      const previous = kept.get(note.pitch)
      if (!previous || note.velocity > previous.velocity) {
        kept.set(note.pitch, {
          pitch: note.pitch,
          velocity: note.velocity,
          trackId: track.id,
          noteId: note.id,
          trackIndex,
          noteIndex,
        })
      }
    })
  })

  return [...kept.values()]
    .sort((a, b) => a.trackIndex - b.trackIndex || a.noteIndex - b.noteIndex)
    .map(({ pitch, velocity, trackId, noteId }) => ({ pitch, velocity, trackId, noteId }))
}

export function inferredChordAt(piece: Piece, beat: number, targetLineId: string): number[] {
  return uniquePitchClasses(soundingPitchesAt(piece, beat, targetLineId).map((entry) => entry.pitch))
}

/** Usable chord: at least two distinct remaining pitch classes. */
export function isUsableChord(remainingPitchClasses: readonly number[]): boolean {
  return remainingPitchClasses.length >= 2
}

/**
 * Previous pitch: the note with the greatest start strictly before the
 * evaluation position. A note covering that position is the current sounding
 * note, not previous. Equal starts keep the first note in note order.
 */
export function previousPitchOnLine(track: Track, beat: number): number | null {
  let best: Note | null = null
  for (const note of track.notes) {
    if (!(note.start < beat)) continue
    if (noteCoversBeat(note, beat)) continue
    if (!best || note.start > best.start) best = note
  }
  return best ? best.pitch : null
}

export function previousPitchesByLine(
  piece: Piece,
  beat: number,
  targetLineId: string,
): Record<string, number | null> {
  const previous: Record<string, number | null> = {}
  for (const track of piece.tracks) {
    if (track.id === targetLineId) continue
    previous[track.id] = previousPitchOnLine(track, beat)
  }
  return previous
}

function lastGridIndexToScan(piece: Piece): number {
  let maxEnd = 0
  for (const track of piece.tracks) {
    for (const note of track.notes) {
      maxEnd = Math.max(maxEnd, note.start + note.duration)
    }
  }
  return Math.ceil(maxEnd / PREDICTION_GRID - GRID_EPS) + 1
}

/**
 * Last 0.25-grid point before the mode position that had sounding notes after
 * mute/solo filtering, excluding the target line. Null when none exists.
 */
export function previousChordAt(
  piece: Piece,
  modePosition: number,
  targetLineId: string,
): number[] | null {
  const modeIndex = Math.round(snapSuggestionBeat(modePosition) / PREDICTION_GRID)
  for (let index = modeIndex - 1; index >= 0; index -= 1) {
    const beat = roundBeat(index * PREDICTION_GRID)
    const sounding = soundingPitchesAt(piece, beat, targetLineId)
    if (sounding.length > 0) {
      return uniquePitchClasses(sounding.map((entry) => entry.pitch))
    }
  }
  return null
}

function samePitchClassSet(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  return a.every((value, index) => value === b[index])
}

/**
 * Mode A positions: every 0.25-grid point where derived pitch-class harmony
 * from non-target lines after mute/solo changes. The first grid counts only
 * when a non-target note remains. An override with no change point uses beat 0.
 */
export function modeAPositions(
  piece: Piece,
  targetLineId: string,
  override: number[] | null,
): number[] {
  const positions: number[] = []
  let previousClasses: number[] | null = null
  const lastIndex = lastGridIndexToScan(piece)

  for (let index = 0; index <= lastIndex; index += 1) {
    const beat = roundBeat(index * PREDICTION_GRID)
    const classes = inferredChordAt(piece, beat, targetLineId)
    if (index === 0) {
      if (classes.length > 0) positions.push(beat)
    } else if (previousClasses && !samePitchClassSet(classes, previousClasses)) {
      positions.push(beat)
    }
    previousClasses = classes
  }

  if (override !== null && positions.length === 0) return [0]
  return positions
}

function latestNoteOnLine(track: Track): Note | null {
  let latest: Note | null = null
  for (const note of track.notes) {
    if (!latest || note.start > latest.start) latest = note
  }
  return latest
}

/**
 * Mode B Latest: selected-line note with the latest start, snapped to the grid
 * point directly before an off-grid start. Null when the line has no note.
 * Next only bounds Latest and is not a second evaluation position.
 */
export function modeBPosition(piece: Piece, targetLineId: string): ModeBPosition | null {
  const track = findTrack(piece, targetLineId)
  if (!track) return null
  const latest = latestNoteOnLine(track)
  if (!latest) return null
  return {
    latestBeat: gridDirectlyBefore(latest.start),
    nextStartBeat: nextGridAfter(latest.start + latest.duration),
  }
}

export function lineRangesForPiece(
  piece: Piece,
  config: PredictionConfig,
): Record<string, LineRange> {
  const ranges: Record<string, LineRange> = {}
  for (const track of piece.tracks) {
    ranges[track.id] = lineRangeFor(config, track.id)
  }
  return ranges
}

function currentChordFrom(inferred: number[], override: number[] | null): number[] {
  if (override === null) return inferred
  return uniquePitchClasses(override)
}

/** Scorer inputs at one evaluation position. The beat is snapped to the 0.25 grid. */
export function scorerInputsAt(
  piece: Piece,
  targetLineId: string,
  beat: number,
  config: PredictionConfig,
): ScorerInputs {
  const evaluationBeat = snapSuggestionBeat(beat)
  const sounding = soundingPitchesAt(piece, evaluationBeat, targetLineId)
  const remainingPitchClasses = uniquePitchClasses(sounding.map((entry) => entry.pitch))
  const inferredChord = remainingPitchClasses
  const target = findTrack(piece, targetLineId)
  const lineRanges = lineRangesForPiece(piece, config)

  return {
    targetLineId,
    evaluationBeat,
    inferredChord,
    override: config.override === null ? null : uniquePitchClasses(config.override),
    currentChord: currentChordFrom(inferredChord, config.override),
    soundingPitches: sounding,
    previousTargetPitch: target ? previousPitchOnLine(target, evaluationBeat) : null,
    previousPitchesByLine: previousPitchesByLine(piece, evaluationBeat, targetLineId),
    previousChord: previousChordAt(piece, evaluationBeat, targetLineId),
    usableChord: isUsableChord(remainingPitchClasses),
    remainingPitchCount: sounding.length,
    remainingPitchClasses,
    completeSilence: sounding.length === 0,
    lineRanges,
    targetRange: lineRangeFor(config, targetLineId),
  }
}

export interface PredictionInputSet {
  highlightMode: PredictionConfig['highlightMode']
  positions: number[]
  inputs: ScorerInputs[]
}

/**
 * Mode positions and scorer inputs for the active line. Neither mode reads the
 * playhead. Mode B with no note on the selected line returns no position.
 */
export function predictionInputs(
  piece: Piece,
  targetLineId: string,
  config: PredictionConfig,
): PredictionInputSet {
  if (config.highlightMode === 'allChords') {
    const positions = modeAPositions(piece, targetLineId, config.override)
    return {
      highlightMode: config.highlightMode,
      positions,
      inputs: positions.map((beat) => scorerInputsAt(piece, targetLineId, beat, config)),
    }
  }

  const modeB = modeBPosition(piece, targetLineId)
  if (!modeB) {
    return { highlightMode: config.highlightMode, positions: [], inputs: [] }
  }
  return {
    highlightMode: config.highlightMode,
    positions: [modeB.latestBeat],
    inputs: [scorerInputsAt(piece, targetLineId, modeB.latestBeat, config)],
  }
}
