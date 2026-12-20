import { create } from 'zustand'
import {
  PREDICTION_STORAGE_KEY,
  PredictionConfigError,
  createDefaultPredictionConfig,
  dropStaleLineIds,
  parsePredictionConfigJson,
  type PredictionConfig,
} from '../types/predictionConfig'
import { usePieceStore } from './pieceStore'

function currentLineIds(): string[] {
  return usePieceStore.getState().piece.tracks.map((track) => track.id)
}

function persist(config: PredictionConfig): void {
  try {
    localStorage.setItem(PREDICTION_STORAGE_KEY, JSON.stringify(config))
  } catch {
    // ignore quota / private mode
  }
}

function loadInitial(): { config: PredictionConfig; error: string | null } {
  const lineIds = currentLineIds()
  const defaults = dropStaleLineIds(createDefaultPredictionConfig(), lineIds)
  try {
    const saved = localStorage.getItem(PREDICTION_STORAGE_KEY)
    if (!saved) {
      persist(defaults)
      return { config: defaults, error: null }
    }
    const parsed = parsePredictionConfigJson(saved, lineIds)
    persist(parsed)
    return { config: parsed, error: null }
  } catch (err) {
    if (err instanceof PredictionConfigError) {
      return {
        config: defaults,
        error: 'Saved prediction config is invalid. Using defaults.',
      }
    }
    return { config: defaults, error: null }
  }
}

interface PredictionConfigState {
  config: PredictionConfig
  loadError: string | null
  setConfig: (config: PredictionConfig) => void
  resetToDefaults: () => void
  pruneToCurrentPiece: () => void
}

const initial = loadInitial()

export const usePredictionConfigStore = create<PredictionConfigState>((set, get) => ({
  config: initial.config,
  loadError: initial.error,
  setConfig: (config) => {
    const next = dropStaleLineIds(config, currentLineIds())
    set({ config: next, loadError: null })
    persist(next)
  },
  resetToDefaults: () => {
    const next = dropStaleLineIds(createDefaultPredictionConfig(), currentLineIds())
    set({ config: next, loadError: null })
    persist(next)
  },
  pruneToCurrentPiece: () => {
    const next = dropStaleLineIds(get().config, currentLineIds())
    if (next === get().config) return
    set({ config: next })
    if (!get().loadError) persist(next)
  },
}))

usePieceStore.subscribe((state, prev) => {
  if (state.piece === prev.piece) return
  usePredictionConfigStore.getState().pruneToCurrentPiece()
})

export { PREDICTION_STORAGE_KEY }
