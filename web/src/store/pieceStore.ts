import { create } from 'zustand'
import demo from '../sample/demo.json'
import {
  clonePiece,
  createNoteId,
  createTrack,
  MAX_TRACKS,
  parsePiece,
  pieceLengthBeats,
  parsePieceJson,
  type Note,
  type Piece,
} from '../types/piece'
import { normalizeCord, sameCord, type Cord } from '../audio/cord'
import { audioEngine, type InstrumentId } from '../audio/engine'
import { recordLine } from '../audio/recordLine'
import { framesToNotes, spliceLineNotes, type BeatWindow, type SungNote } from '../audio/sing'

const STORAGE_KEY = 'lineweaver.piece'
const INSTRUMENT_KEY = 'lineweaver.instrument'
/** Safety stop for a whole-line take, in beats. A cord ends itself. */
const SING_CAP_BEATS = 256

let singAbort: AbortController | null = null
let singGeneration = 0
let singPitchAt = 0

function singFailure(err: unknown): string | null {
  if (err instanceof DOMException && err.name === 'AbortError') return null
  if (err instanceof DOMException && err.name === 'NotFoundError') return 'No microphone found.'
  if (
    err instanceof DOMException &&
    (err.name === 'NotAllowedError' || err.name === 'SecurityError')
  ) {
    return 'Microphone is blocked.'
  }
  return 'Could not use the microphone.'
}

function loadInstrument(): InstrumentId {
  try {
    const saved = localStorage.getItem(INSTRUMENT_KEY)
    if (saved === 'organ' || saved === 'piano') return saved
  } catch {
    // ignore
  }
  return 'organ'
}

function persistInstrument(instrument: InstrumentId): void {
  try {
    localStorage.setItem(INSTRUMENT_KEY, instrument)
  } catch {
    // ignore quota / private mode
  }
}

function loadInitialPiece(): Piece {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) return parsePieceJson(saved)
  } catch {
    // fall through to demo
  }
  return parsePiece(demo)
}

function persist(piece: Piece): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(piece))
  } catch {
    // ignore quota / private mode
  }
}

type SelectedNote = { trackId: string; noteId: string } | null

interface PieceState {
  piece: Piece
  loop: boolean
  cord: Cord | null
  instrument: InstrumentId
  isPlaying: boolean
  playheadBeats: number
  singing: 'count' | 'listen' | null
  singPitch: number | null
  singMessage: string | null
  singTrackId: string | null
  selected: SelectedNote
  activeTrackId: string
  setPiece: (piece: Piece, opts?: { confirm?: boolean }) => boolean
  setActiveTrackId: (trackId: string) => void
  setBpm: (bpm: number) => void
  setLoop: (loop: boolean) => void
  setCord: (cord: Cord | null) => void
  setInstrument: (instrument: InstrumentId) => Promise<void>
  setSelected: (selected: SelectedNote) => void
  setPlayheadBeats: (beats: number) => void
  setTrackMute: (trackId: string, muted: boolean) => void
  setTrackSolo: (trackId: string, solo: boolean) => void
  transposeTrack: (trackId: string, semitones: number) => void
  updateNote: (
    trackId: string,
    noteId: string,
    patch: Partial<Pick<Note, 'pitch' | 'start' | 'duration'>>,
    opts?: { syncAudio?: boolean },
  ) => void
  addNote: (trackId: string, note: Omit<Note, 'id'> & { id?: string }) => void
  deleteNote: (trackId: string, noteId: string) => void
  deleteSelected: () => void
  addTrack: () => void
  removeTrack: (trackId: string) => void
  replaceLineNotes: (trackId: string, notes: SungNote[], range: BeatWindow | null) => void
  startSinging: () => Promise<void>
  stopSinging: () => void
  play: () => Promise<void>
  playTonesAt: (beat: number) => Promise<void>
  pause: () => void
  stop: () => void
  syncAudio: () => void
}

function withPiece(piece: Piece, mutate: (draft: Piece) => void): Piece {
  const draft = clonePiece(piece)
  mutate(draft)
  return draft
}

export const usePieceStore = create<PieceState>((set, get) => ({
  piece: loadInitialPiece(),
  loop: true,
  cord: null,
  instrument: loadInstrument(),
  isPlaying: false,
  playheadBeats: 0,
  singing: null,
  singPitch: null,
  singMessage: null,
  singTrackId: null,
  selected: null,
  activeTrackId: loadInitialPiece().tracks[0]?.id ?? '',

  syncAudio: () => {
    const piece = get().piece
    const cord = normalizeCord(get().cord, pieceLengthBeats(piece))
    if (!sameCord(cord, get().cord)) set({ cord })
    audioEngine.setCord(cord)
    audioEngine.loadPiece(piece)
    audioEngine.setLoop(get().loop)
  },

  setPiece: (piece) => {
    const running = audioEngine.playing && !get().singing
    if (running) audioEngine.stop()
    const activeTrackId = piece.tracks.some((t) => t.id === get().activeTrackId)
      ? get().activeTrackId
      : (piece.tracks[0]?.id ?? '')
    set({ piece, selected: null, activeTrackId })
    persist(piece)
    get().syncAudio()
    if (running) {
      const start = get().cord?.start ?? 0
      audioEngine.playFrom(start)
      set({ playheadBeats: start })
    }
    return true
  },

  setActiveTrackId: (activeTrackId) => set({ activeTrackId }),

  setBpm: (bpm) => {
    const piece = withPiece(get().piece, (draft) => {
      draft.bpm = Math.min(300, Math.max(20, Math.round(bpm)))
    })
    set({ piece })
    persist(piece)
    get().syncAudio()
  },

  setLoop: (loop) => {
    set({ loop })
    audioEngine.setLoop(loop)
  },

  setCord: (cord) => {
    const next = normalizeCord(cord, pieceLengthBeats(get().piece))
    set({ cord: next })
    audioEngine.setCord(next)
    get().syncAudio()
    if (!next) return
    if (!get().isPlaying) {
      audioEngine.seekBeats(next.start)
      set({ playheadBeats: next.start })
      return
    }
    audioEngine.placeForCord()
    set({ playheadBeats: audioEngine.getPositionBeats() })
  },

  setInstrument: async (instrument) => {
    const holding = audioEngine.isHolding()
    set({ instrument })
    persistInstrument(instrument)
    await audioEngine.setInstrument(instrument)
    if (holding) set({ isPlaying: false })
    const applied = audioEngine.getInstrument()
    if (applied !== instrument) {
      set({ instrument: applied })
      persistInstrument(applied)
    }
  },

  setSelected: (selected) => set({ selected }),

  setPlayheadBeats: (playheadBeats) => set({ playheadBeats }),

  setTrackMute: (trackId, muted) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      if (track) track.muted = muted
    })
    set({ piece })
    persist(piece)
    get().syncAudio()
  },

  setTrackSolo: (trackId, solo) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      if (track) track.solo = solo
    })
    set({ piece })
    persist(piece)
    get().syncAudio()
  },

  transposeTrack: (trackId, semitones) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      if (!track) return
      for (const note of track.notes) {
        note.pitch = Math.min(127, Math.max(0, note.pitch + semitones))
      }
    })
    set({ piece })
    persist(piece)
    get().syncAudio()
  },

  updateNote: (trackId, noteId, patch, opts) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      const note = track?.notes.find((n) => n.id === noteId)
      if (!note) return
      if (patch.pitch !== undefined) note.pitch = Math.min(127, Math.max(0, Math.round(patch.pitch)))
      if (patch.start !== undefined) note.start = Math.max(0, patch.start)
      if (patch.duration !== undefined) note.duration = Math.max(0.25, patch.duration)
    })
    set({ piece })
    persist(piece)
    if (opts?.syncAudio !== false) get().syncAudio()
  },

  addNote: (trackId, note) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      if (!track) return
      track.notes.push({
        id: note.id ?? createNoteId(),
        pitch: note.pitch,
        start: note.start,
        duration: note.duration,
        velocity: note.velocity,
      })
    })
    set({ piece })
    persist(piece)
    get().syncAudio()
  },

  deleteNote: (trackId, noteId) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      if (!track) return
      track.notes = track.notes.filter((n) => n.id !== noteId)
    })
    const selected = get().selected
    set({
      piece,
      selected: selected?.noteId === noteId ? null : selected,
    })
    persist(piece)
    get().syncAudio()
  },

  deleteSelected: () => {
    const { selected } = get()
    if (!selected) return
    get().deleteNote(selected.trackId, selected.noteId)
  },

  addTrack: () => {
    const { piece } = get()
    if (piece.tracks.length >= MAX_TRACKS) return
    const next = withPiece(piece, (draft) => {
      draft.tracks.push(createTrack(draft.tracks))
    })
    const added = next.tracks[next.tracks.length - 1]
    set({ piece: next, activeTrackId: added?.id ?? get().activeTrackId })
    persist(next)
    get().syncAudio()
  },

  removeTrack: (trackId) => {
    const { piece, selected, activeTrackId } = get()
    if (piece.tracks.length <= 1) return
    if (!piece.tracks.some((t) => t.id === trackId)) return
    const next = withPiece(piece, (draft) => {
      draft.tracks = draft.tracks.filter((t) => t.id !== trackId)
    })
    const nextActive =
      activeTrackId === trackId ? (next.tracks[0]?.id ?? '') : activeTrackId
    set({
      piece: next,
      activeTrackId: nextActive,
      selected: selected?.trackId === trackId ? null : selected,
    })
    persist(next)
    get().syncAudio()
  },

  replaceLineNotes: (trackId, notes, range) => {
    const piece = withPiece(get().piece, (draft) => {
      const track = draft.tracks.find((t) => t.id === trackId)
      if (!track) return
      track.notes = spliceLineNotes(track.notes, notes, range)
    })
    const selected = get().selected
    const selectedStillThere =
      selected != null &&
      piece.tracks.some(
        (track) =>
          track.id === selected.trackId && track.notes.some((note) => note.id === selected.noteId),
      )
    set({ piece, selected: selectedStillThere ? selected : null })
    persist(piece)
    get().syncAudio()
  },

  startSinging: async () => {
    if (get().singing) return
    const trackId = get().activeTrackId
    if (!get().piece.tracks.some((track) => track.id === trackId)) return

    if (get().isPlaying || audioEngine.isHolding()) {
      audioEngine.stop()
      set({ isPlaying: false })
    }

    const section = get().cord
    const fromBeat = section?.start ?? 0
    const window: BeatWindow = section
      ? { start: section.start, end: section.end }
      : { start: fromBeat, end: fromBeat + SING_CAP_BEATS }

    const generation = ++singGeneration
    const abort = new AbortController()
    singAbort = abort
    singPitchAt = 0
    audioEngine.seekBeats(fromBeat)
    set({
      singing: 'count',
      singPitch: null,
      singMessage: null,
      singTrackId: trackId,
      isPlaying: true,
      playheadBeats: fromBeat,
    })

    let armed = false
    const finish = (message: string | null) => {
      if (generation !== singGeneration) return
      audioEngine.seekBeats(fromBeat)
      set({
        singing: null,
        isPlaying: false,
        singPitch: null,
        singTrackId: null,
        singMessage: message,
        playheadBeats: fromBeat,
      })
    }

    try {
      const frames = await recordLine({
        bpm: get().piece.bpm,
        untilBeat: window.end,
        signal: abort.signal,
        onArmed: (startAt) => {
          if (generation !== singGeneration || abort.signal.aborted) return
          armed = true
          audioEngine.beginTake(get().piece, trackId, fromBeat, section, startAt)
        },
        onDownbeat: () => {
          if (generation !== singGeneration || abort.signal.aborted) return
          set({ singing: 'listen' })
        },
        onPitch: (midi) => {
          if (generation !== singGeneration) return
          if (midi != null) {
            singPitchAt = performance.now()
            set({ singPitch: midi })
            return
          }
          if (performance.now() - singPitchAt > 160) set({ singPitch: null })
        },
      })
      if (generation !== singGeneration) return

      audioEngine.endTake()
      const sung = framesToNotes(frames, window)
      const trackGone = !get().piece.tracks.some((track) => track.id === trackId)
      if (trackGone || sung.length === 0) {
        get().syncAudio()
        finish(sung.length === 0 ? 'No tones heard.' : null)
        return
      }
      get().replaceLineNotes(trackId, sung, section)
      finish(null)
    } catch (err) {
      if (armed) audioEngine.endTake()
      if (generation !== singGeneration) return
      get().syncAudio()
      finish(singFailure(err))
    }
  },

  stopSinging: () => {
    singAbort?.abort()
  },

  play: async () => {
    if (get().singing) {
      get().stopSinging()
      return
    }
    get().syncAudio()
    await audioEngine.play()
    set({ isPlaying: true })
  },

  playTonesAt: async (beat) => {
    const { piece } = get()
    const anySolo = piece.tracks.some((track) => track.solo)
    const byPitch = new Map<number, number>()
    for (const track of piece.tracks) {
      const sounds = anySolo ? track.solo : !track.muted
      if (!sounds) continue
      for (const note of track.notes) {
        if (beat < note.start || beat > note.start + note.duration) continue
        const previous = byPitch.get(note.pitch)
        if (previous === undefined || note.velocity > previous) byPitch.set(note.pitch, note.velocity)
      }
    }
    if (byPitch.size === 0) return
    const notes = [...byPitch].map(([pitch, velocity]) => ({ pitch, velocity }))
    await audioEngine.holdTones(notes, beat)
    set({ isPlaying: true, playheadBeats: beat })
  },

  pause: () => {
    if (get().singing) {
      get().stopSinging()
      return
    }
    audioEngine.pause()
    set({ isPlaying: false })
  },

  stop: () => {
    if (get().singing) {
      get().stopSinging()
      return
    }
    audioEngine.stop()
    set({ isPlaying: false, playheadBeats: get().cord?.start ?? 0 })
  },
}))

audioEngine.setOnEnded(() => {
  const { cord, playheadBeats } = usePieceStore.getState()
  usePieceStore.setState({
    isPlaying: false,
    playheadBeats: cord?.end ?? playheadBeats,
  })
})

void audioEngine.setInstrument(loadInstrument())

export { STORAGE_KEY }
