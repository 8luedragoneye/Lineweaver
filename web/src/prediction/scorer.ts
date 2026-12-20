import type { ScorerInputs } from './musicalInputs'
import { pitchClass } from './musicalInputs'
import {
  isFactorOff,
  type PredictionWeights,
} from '../types/predictionConfig'

export interface ScoredPitch {
  pitch: number
  score: number
}

/** Good notes are capped at the top 6 after the 70% rule. */
export const GOOD_NOTE_CAP = 6
export const GOOD_NOTE_FRACTION = 0.7

function addFactor(score: number, weight: number): number {
  if (isFactorOff(weight)) return score
  return score + weight
}

/**
 * Vertical interval class after mod 12. Unison and octave are the same.
 * Later named weights replace the earlier coarse buckets for those intervals.
 */
export function verticalIntervalWeight(
  intervalClass: number,
  weights: PredictionWeights,
): number {
  switch (intervalClass) {
    case 0:
      return weights.unison
    case 1:
    case 6:
    case 11:
      return weights.dissonantVertical
    case 2:
    case 10:
      return weights.majorSecondMinorSeventh
    case 3:
    case 4:
    case 7:
    case 8:
    case 9:
      return weights.goodVertical
    case 5:
      return weights.perfectFourth
    default:
      return weights.otherUnnamedIntervals
  }
}

export function melodicDistanceWeight(
  distance: number,
  weights: PredictionWeights,
): number {
  if (distance <= 2) return weights.melodicStep
  if (distance <= 5) return weights.melodicThirdFourth
  return weights.largerLeap
}

function chordToneApplies(inputs: ScorerInputs): boolean {
  return inputs.override !== null || inputs.usableChord
}

/** Score one candidate from the decided inputs and calculation weights. */
export function scoreCandidate(
  pitch: number,
  inputs: ScorerInputs,
  weights: PredictionWeights,
): number {
  let score = 0
  const candidateClass = pitchClass(pitch)

  if (chordToneApplies(inputs) && inputs.currentChord.includes(candidateClass)) {
    score = addFactor(score, weights.chordTone)
  }

  for (const sounding of inputs.soundingPitches) {
    const intervalClass = Math.abs(pitch - sounding.pitch) % 12
    score = addFactor(score, verticalIntervalWeight(intervalClass, weights))
  }

  if (inputs.previousTargetPitch !== null) {
    const distance = Math.abs(pitch - inputs.previousTargetPitch)
    score = addFactor(score, melodicDistanceWeight(distance, weights))
  }

  if (
    inputs.previousChord !== null &&
    inputs.previousChord.includes(candidateClass)
  ) {
    score = addFactor(score, weights.previousChordResolution)
  }

  // Parallel fifths and octaves default to weight 0, which turns the factor off.
  return score
}

/**
 * Rank every MIDI pitch inside the target line’s min and max.
 * Higher score first; equal scores prefer the lower MIDI number.
 */
export function scoreCandidates(
  inputs: ScorerInputs,
  weights: PredictionWeights,
): ScoredPitch[] {
  const ranked: ScoredPitch[] = []
  for (let pitch = inputs.targetRange.min; pitch <= inputs.targetRange.max; pitch += 1) {
    ranked.push({ pitch, score: scoreCandidate(pitch, inputs, weights) })
  }
  ranked.sort((a, b) => b.score - a.score || a.pitch - b.pitch)
  return ranked
}

/**
 * Good notes from a ranked list. Best score ≤ 0 yields none.
 * Otherwise keep pitches at least 70% of the best score, capped at top 6.
 */
export function goodNotes(ranked: readonly ScoredPitch[]): ScoredPitch[] {
  if (ranked.length === 0) return []
  const best = ranked[0].score
  if (best <= 0) return []
  const threshold = best * GOOD_NOTE_FRACTION
  return ranked.filter((entry) => entry.score >= threshold).slice(0, GOOD_NOTE_CAP)
}

/** Each Mode A position is scored on its own inputs. */
export function scoreInputPositions(
  inputs: readonly ScorerInputs[],
  weights: PredictionWeights,
): ScoredPitch[][] {
  return inputs.map((entry) => scoreCandidates(entry, weights))
}
