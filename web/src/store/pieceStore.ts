import { create } from 'zustand'
import demo from '../sample/demo.json'
import {
  clonePiece,
  createNoteId,
  parsePiece,
  parsePieceJson,
  type Note,
  type Piece,
} from '../types/piece'
import { audioEngine } from '../audio/engine'

const STORAGE_KEY = 'lineweaver.piece'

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
  isPlaying: boolean
  playheadBeats: number
  selected: SelectedNote
  setPiece: (piece: Piece, opts?: { confirm?: boolean }) => boolean
  setBpm: (bpm: number) => void
  setLoop: (loop: boolean) => void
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
  play: () => Promise<void>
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
  isPlaying: false,
  playheadBeats: 0,
  selected: null,

  syncAudio: () => {
    const { piece, loop } = get()
    audioEngine.loadPiece(piece)
    audioEngine.setLoop(loop)
  },

  setPiece: (piece) => {
    set({ piece, selected: null })
    persist(piece)
    get().syncAudio()
    return true
  },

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

  play: async () => {
    get().syncAudio()
    await audioEngine.play()
    set({ isPlaying: true })
  },

  pause: () => {
    audioEngine.pause()
    set({ isPlaying: false })
  },

  stop: () => {
    audioEngine.stop()
    set({ isPlaying: false, playheadBeats: 0 })
  },
}))

export { STORAGE_KEY }
