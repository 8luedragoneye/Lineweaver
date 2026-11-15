import { quantizeBeat, MIN_CORD_BEATS } from './cord'
import { createNoteId, type Note } from '../types/piece'

/** How far a frame can sit from the note's median before it might be a new tone. */
const STICK_SEMITONES = 0.8
/** Frames that must agree before a pitch jump becomes its own tone. */
const CONFIRM_FRAMES = 3
/** Unvoiced gap, in beats, that ends a tone. */
const GAP_BEATS = 0.14
const MIN_FRAMES = 2
const MIN_BEATS = 0.08

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export type SungFrame = {
  beat: number
  /** Continuous MIDI pitch. Null is a breath, a consonant, or silence. */
  midi: number | null
  rms: number
}

export type SungNote = {
  pitch: number
  start: number
  duration: number
  velocity: number
}

export type BeatWindow = { start: number; end: number }

type Draft = {
  startBeat: number
  endBeat: number
  pitches: number[]
  rms: number[]
  stray: SungFrame[]
  gapAt: number | null
}

export function midiName(midi: number): string {
  const rounded = Math.round(midi)
  const octave = Math.floor(rounded / 12) - 1
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12]
  return `${name}${octave}`
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]
  return (sorted[mid - 1] + sorted[mid]) / 2
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function velocityFromRms(rms: number[]): number {
  const level = median(rms)
  const velocity = 0.4 + Math.min(1, level / 0.12) * 0.6
  return Math.round(clamp(velocity, 0.4, 1) * 100) / 100
}

function toGrid(draft: Draft, window: BeatWindow): SungNote | null {
  if (draft.pitches.length < MIN_FRAMES) return null
  if (draft.endBeat - draft.startBeat < MIN_BEATS) return null

  const pitch = clamp(Math.round(median(draft.pitches)), 0, 127)
  let start = quantizeBeat(draft.startBeat)
  let end = quantizeBeat(Math.max(draft.endBeat, draft.startBeat + MIN_CORD_BEATS))
  if (end <= start) end = quantizeBeat(start + MIN_CORD_BEATS)

  const windowEnd = Number.isFinite(window.end) ? window.end : end
  start = Math.max(start, window.start)
  end = Math.min(end, windowEnd)
  if (end - start < MIN_CORD_BEATS - 1e-6) return null

  return {
    pitch,
    start,
    duration: Math.round((end - start) * 1000) / 1000,
    velocity: velocityFromRms(draft.rms),
  }
}

function pushNote(notes: SungNote[], note: SungNote): void {
  const prev = notes[notes.length - 1]
  if (!prev) {
    notes.push(note)
    return
  }
  const prevEnd = prev.start + prev.duration
  if (note.pitch === prev.pitch && note.start <= prevEnd + 1e-6) {
    const end = Math.max(prevEnd, note.start + note.duration)
    prev.duration = Math.round((end - prev.start) * 1000) / 1000
    prev.velocity = Math.max(prev.velocity, note.velocity)
    return
  }
  const start = Math.max(note.start, prevEnd)
  const end = note.start + note.duration
  if (end - start < MIN_CORD_BEATS - 1e-6) return
  notes.push({
    ...note,
    start,
    duration: Math.round((end - start) * 1000) / 1000,
  })
}

/**
 * Turn a sung pitch stream into one monophonic line.
 * `window` is the whole line, or the cord when the take fills a section.
 */
export function framesToNotes(frames: SungFrame[], window: BeatWindow): SungNote[] {
  const drafts: Draft[] = []
  let draft: Draft | null = null

  const close = () => {
    if (!draft) return
    drafts.push(draft)
    draft = null
  }

  for (const frame of frames) {
    if (frame.beat < window.start) continue
    if (frame.beat > window.end) break

    if (frame.midi == null) {
      if (!draft) continue
      draft.stray = []
      if (draft.gapAt == null) draft.gapAt = frame.beat
      if (frame.beat - draft.gapAt >= GAP_BEATS) close()
      continue
    }

    if (!draft) {
      draft = {
        startBeat: frame.beat,
        endBeat: frame.beat,
        pitches: [frame.midi],
        rms: [frame.rms],
        stray: [],
        gapAt: null,
      }
      continue
    }

    draft.gapAt = null
    const center = median(draft.pitches)
    if (Math.abs(frame.midi - center) <= STICK_SEMITONES) {
      draft.pitches.push(frame.midi)
      draft.rms.push(frame.rms)
      draft.endBeat = frame.beat
      draft.stray = []
      continue
    }

    draft.stray.push(frame)
    if (draft.stray.length < CONFIRM_FRAMES) continue
    const stray: SungFrame[] = draft.stray
    const strayPitch: number[] = []
    for (const item of stray) {
      if (item.midi != null) strayPitch.push(item.midi)
    }
    if (strayPitch.length < CONFIRM_FRAMES) {
      draft.stray = []
      continue
    }
    const strayCenter = median(strayPitch)
    const agreed = strayPitch.every((midi) => Math.abs(midi - strayCenter) <= STICK_SEMITONES)
    if (!agreed) {
      draft.stray = []
      continue
    }
    close()
    draft = {
      startBeat: stray[0].beat,
      endBeat: stray[stray.length - 1].beat,
      pitches: strayPitch,
      rms: stray.map((item) => item.rms),
      stray: [],
      gapAt: null,
    }
  }

  if (draft && Number.isFinite(window.end) && draft.gapAt == null && window.end - draft.endBeat < 0.2) {
    draft.endBeat = window.end
  }
  close()

  const notes: SungNote[] = []
  for (const item of drafts) {
    const note = toGrid(item, window)
    if (note) pushNote(notes, note)
  }
  return notes
}

/** Replace a whole line, or only the notes that overlap `range`. */
export function spliceLineNotes(existing: Note[], incoming: SungNote[], range: BeatWindow | null): Note[] {
  if (!range) {
    return incoming.map((note) => ({ ...note, id: createNoteId() }))
  }

  const kept: Note[] = []
  for (const note of existing) {
    const end = note.start + note.duration
    const overlaps = end > range.start + 1e-6 && note.start < range.end - 1e-6
    if (!overlaps) {
      kept.push(note)
      continue
    }
    if (note.start < range.start - 1e-6) {
      const duration = Math.round((range.start - note.start) * 1000) / 1000
      if (duration >= MIN_CORD_BEATS - 1e-6) kept.push({ ...note, duration })
    }
    if (end > range.end + 1e-6) {
      const duration = Math.round((end - range.end) * 1000) / 1000
      if (duration >= MIN_CORD_BEATS - 1e-6) {
        kept.push({ ...note, id: createNoteId(), start: range.end, duration })
      }
    }
  }

  for (const note of incoming) {
    kept.push({ ...note, id: createNoteId() })
  }
  kept.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  return kept
}
