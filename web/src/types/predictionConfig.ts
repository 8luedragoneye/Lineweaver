export type HighlightMode = 'allChords' | 'latestNext'

export interface LineRange {
  min: number
  max: number
}

export interface PredictionWeights {
  chordTone: number
  goodVertical: number
  mildVertical: number
  dissonantVertical: number
  unison: number
  perfectFourth: number
  majorSecondMinorSeventh: number
  otherUnnamedIntervals: number
  parallelFifthsOctaves: number
  melodicStep: number
  melodicThirdFourth: number
  largerLeap: number
  previousChordResolution: number
}

export interface PredictionConfig {
  highlightMode: HighlightMode
  override: number[] | null
  lineRanges: Record<string, LineRange>
  weights: PredictionWeights
}

export const DEFAULT_LINE_MIN = 48
export const DEFAULT_LINE_MAX = 72
export const DEFAULT_HIGHLIGHT_MODE: HighlightMode = 'latestNext'
export const PREDICTION_STORAGE_KEY = 'lineweaver.prediction'
export const PREDICTION_CONFIG_FILENAME = 'lineweaver-prediction.json'

export const DEFAULT_PREDICTION_WEIGHTS: PredictionWeights = {
  chordTone: 50,
  goodVertical: 12,
  mildVertical: 0,
  dissonantVertical: -20,
  unison: 12,
  perfectFourth: 4,
  majorSecondMinorSeventh: 0,
  otherUnnamedIntervals: 0,
  parallelFifthsOctaves: 0,
  melodicStep: 15,
  melodicThirdFourth: 6,
  largerLeap: -8,
  previousChordResolution: 8,
}

export const DEFAULT_LINE_RANGE: LineRange = {
  min: DEFAULT_LINE_MIN,
  max: DEFAULT_LINE_MAX,
}

export class PredictionConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PredictionConfigError'
  }
}

const WEIGHT_KEYS = Object.keys(DEFAULT_PREDICTION_WEIGHTS) as (keyof PredictionWeights)[]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new PredictionConfigError(`${field} must be a finite number`)
  }
  return value
}

function asMidiInteger(value: unknown, field: string): number {
  const n = asFiniteNumber(value, field)
  if (!Number.isInteger(n) || n < 0 || n > 127) {
    throw new PredictionConfigError(`${field} must be an integer 0–127`)
  }
  return n
}

function parseHighlightMode(value: unknown): HighlightMode {
  if (value === 'allChords' || value === 'latestNext') return value
  throw new PredictionConfigError('highlightMode must be allChords or latestNext')
}

function parseOverride(value: unknown): number[] | null {
  if (value === null) return null
  if (!Array.isArray(value)) {
    throw new PredictionConfigError('override must be null or an array of pitch classes')
  }
  return value.map((entry, index) => {
    const n = asFiniteNumber(entry, `override[${index}]`)
    if (!Number.isInteger(n) || n < 0 || n > 11) {
      throw new PredictionConfigError(`override[${index}] must be an integer pitch class 0–11`)
    }
    return n
  })
}

function parseLineRange(raw: unknown, lineId: string): LineRange {
  if (!isRecord(raw)) {
    throw new PredictionConfigError(`lineRanges.${lineId} must be an object`)
  }
  const min = asMidiInteger(raw.min, `lineRanges.${lineId}.min`)
  const max = asMidiInteger(raw.max, `lineRanges.${lineId}.max`)
  if (min > max) {
    throw new PredictionConfigError(`lineRanges.${lineId} must satisfy 0 ≤ min ≤ max ≤ 127`)
  }
  return { min, max }
}

function parseLineRanges(raw: unknown, existingLineIds: ReadonlySet<string> | null): Record<string, LineRange> {
  if (!isRecord(raw)) {
    throw new PredictionConfigError('lineRanges must be an object')
  }
  const lineRanges: Record<string, LineRange> = {}
  for (const [lineId, value] of Object.entries(raw)) {
    if (lineId.length === 0) {
      throw new PredictionConfigError('lineRanges keys must be non-empty line ids')
    }
    if (existingLineIds && !existingLineIds.has(lineId)) continue
    lineRanges[lineId] = parseLineRange(value, lineId)
  }
  return lineRanges
}

function parseWeights(raw: unknown): PredictionWeights {
  if (!isRecord(raw)) {
    throw new PredictionConfigError('weights must be an object')
  }
  const weights = { ...DEFAULT_PREDICTION_WEIGHTS }
  for (const key of WEIGHT_KEYS) {
    if (!(key in raw)) {
      throw new PredictionConfigError(`weights.${key} is required`)
    }
    weights[key] = asFiniteNumber(raw[key], `weights.${key}`)
  }
  return weights
}

/** A scoring factor is off when its config weight is 0. */
export function isFactorOff(weight: number): boolean {
  return weight === 0
}

export function createDefaultPredictionConfig(): PredictionConfig {
  return {
    highlightMode: DEFAULT_HIGHLIGHT_MODE,
    override: null,
    lineRanges: {},
    weights: { ...DEFAULT_PREDICTION_WEIGHTS },
  }
}

export function lineRangeFor(config: PredictionConfig, lineId: string): LineRange {
  return config.lineRanges[lineId] ?? { ...DEFAULT_LINE_RANGE }
}

/** Drop config entries whose line id is not in the current piece. Silent; no error. */
export function dropStaleLineIds(
  config: PredictionConfig,
  lineIds: Iterable<string>,
): PredictionConfig {
  const existing = lineIds instanceof Set ? lineIds : new Set(lineIds)
  const lineRanges: Record<string, LineRange> = {}
  let dropped = false
  for (const [lineId, range] of Object.entries(config.lineRanges)) {
    if (!existing.has(lineId)) {
      dropped = true
      continue
    }
    lineRanges[lineId] = range
  }
  if (!dropped) return config
  return { ...config, lineRanges }
}

export function parsePredictionConfig(
  raw: unknown,
  existingLineIds?: Iterable<string>,
): PredictionConfig {
  if (!isRecord(raw)) {
    throw new PredictionConfigError('Prediction config must be an object')
  }
  const ids = existingLineIds ? new Set(existingLineIds) : null
  return {
    highlightMode: parseHighlightMode(raw.highlightMode),
    override: parseOverride(raw.override),
    lineRanges: parseLineRanges(raw.lineRanges, ids),
    weights: parseWeights(raw.weights),
  }
}

export function parsePredictionConfigJson(
  text: string,
  existingLineIds?: Iterable<string>,
): PredictionConfig {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new PredictionConfigError('Invalid JSON')
  }
  return parsePredictionConfig(raw, existingLineIds)
}

export function serializePredictionConfig(config: PredictionConfig): string {
  return JSON.stringify(config, null, 2)
}
