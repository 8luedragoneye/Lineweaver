export interface Note {
  id: string
  pitch: number
  start: number
  duration: number
  velocity: number
}

export interface Track {
  id: string
  name: string
  color: string
  muted: boolean
  solo: boolean
  notes: Note[]
}

export interface Piece {
  version: 1
  bpm: number
  tracks: Track[]
}

export class PieceValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PieceValidationError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new PieceValidationError(`${field} must be a finite number`)
  }
  return value
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new PieceValidationError(`${field} must be a non-empty string`)
  }
  return value
}

function asBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new PieceValidationError(`${field} must be a boolean`)
  }
  return value
}

function normalizeNote(raw: unknown, index: number): Note {
  if (!isRecord(raw)) {
    throw new PieceValidationError(`notes[${index}] must be an object`)
  }
  const pitch = asNumber(raw.pitch, `notes[${index}].pitch`)
  const start = asNumber(raw.start, `notes[${index}].start`)
  const duration = asNumber(raw.duration, `notes[${index}].duration`)
  const velocity =
    raw.velocity === undefined ? 0.8 : asNumber(raw.velocity, `notes[${index}].velocity`)

  if (pitch < 0 || pitch > 127) {
    throw new PieceValidationError(`notes[${index}].pitch must be 0–127`)
  }
  if (start < 0) {
    throw new PieceValidationError(`notes[${index}].start must be >= 0`)
  }
  if (duration <= 0) {
    throw new PieceValidationError(`notes[${index}].duration must be > 0`)
  }
  if (velocity < 0 || velocity > 1) {
    throw new PieceValidationError(`notes[${index}].velocity must be 0–1`)
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `n-${index}-${Math.random().toString(36).slice(2, 8)}`,
    pitch: Math.round(pitch),
    start,
    duration,
    velocity,
  }
}

function normalizeTrack(raw: unknown, index: number): Track {
  if (!isRecord(raw)) {
    throw new PieceValidationError(`tracks[${index}] must be an object`)
  }
  if (!Array.isArray(raw.notes)) {
    throw new PieceValidationError(`tracks[${index}].notes must be an array`)
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `t-${index}`,
    name: asString(raw.name, `tracks[${index}].name`),
    color: typeof raw.color === 'string' && raw.color ? raw.color : '#888888',
    muted: raw.muted === undefined ? false : asBoolean(raw.muted, `tracks[${index}].muted`),
    solo: raw.solo === undefined ? false : asBoolean(raw.solo, `tracks[${index}].solo`),
    notes: raw.notes.map((note, noteIndex) => normalizeNote(note, noteIndex)),
  }
}

/** Parse and normalize unknown JSON into a valid Piece. */
export function parsePiece(raw: unknown): Piece {
  if (!isRecord(raw)) {
    throw new PieceValidationError('Piece must be an object')
  }

  const version = asNumber(raw.version, 'version')
  if (version !== 1) {
    throw new PieceValidationError('version must be 1')
  }

  const bpm = asNumber(raw.bpm, 'bpm')
  if (bpm < 20 || bpm > 300) {
    throw new PieceValidationError('bpm must be between 20 and 300')
  }

  if (!Array.isArray(raw.tracks) || raw.tracks.length === 0) {
    throw new PieceValidationError('tracks must be a non-empty array')
  }

  return {
    version: 1,
    bpm,
    tracks: raw.tracks.map((track, index) => normalizeTrack(track, index)),
  }
}

export function parsePieceJson(text: string): Piece {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new PieceValidationError('Invalid JSON')
  }
  return parsePiece(raw)
}

/** Parse piece JSON, including optional markdown fences. */
export function parsePieceText(text: string): Piece {
  const trimmed = text.trim()
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  return parsePieceJson(fence ? fence[1].trim() : trimmed)
}

export function pieceLengthBeats(piece: Piece): number {
  let max = 4
  for (const track of piece.tracks) {
    for (const note of track.notes) {
      max = Math.max(max, note.start + note.duration)
    }
  }
  return Math.max(4, Math.ceil(max))
}

export function createNoteId(): string {
  return `n-${Math.random().toString(36).slice(2, 10)}`
}

export function createTrackId(): string {
  return `t-${Math.random().toString(36).slice(2, 10)}`
}

const LINE_COLORS = [
  '#e07a5f',
  '#81b29a',
  '#3d405b',
  '#f2cc8f',
  '#9b5de5',
  '#00bbf9',
  '#f15bb5',
  '#e9c46a',
]

export const MAX_TRACKS = 12

export function createTrack(existing: Track[]): Track {
  let n = existing.length + 1
  while (existing.some((t) => t.name === `Line ${n}`)) n += 1
  return {
    id: createTrackId(),
    name: `Line ${n}`,
    color: LINE_COLORS[existing.length % LINE_COLORS.length],
    muted: false,
    solo: false,
    notes: [],
  }
}

export function pieceFromTrack(piece: Piece, track: Track): Piece {
  return {
    version: 1,
    bpm: piece.bpm,
    tracks: [structuredClone(track)],
  }
}

export function clonePiece(piece: Piece): Piece {
  return structuredClone(piece)
}
