import { useMemo, useState } from 'react'
import { copyPredictionConfig, downloadPredictionConfig } from '../file/predictionConfig'
import { predictionInputs, uniquePitchClasses } from '../prediction/musicalInputs'
import { usePieceStore } from '../store/pieceStore'
import { usePredictionConfigStore } from '../store/predictionConfigStore'
import type { Piece } from '../types/piece'
import {
  lineRangeFor,
  type HighlightMode,
  type LineRange,
  type PredictionConfig,
} from '../types/predictionConfig'

const PITCH_CLASSES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const

function formatPitchClasses(classes: readonly number[]): string {
  if (classes.length === 0) return '[]'
  return `[${classes.join(', ')}]`
}

function tabInferredChord(
  piece: Piece,
  targetLineId: string,
  config: PredictionConfig,
): number[] | null {
  const set = predictionInputs(piece, targetLineId, config)
  if (set.positions.length === 0) return null
  return set.inputs[0]?.inferredChord ?? null
}

function LineRangeFields({
  lineId,
  name,
  color,
  range,
  onCommit,
}: {
  lineId: string
  name: string
  color: string
  range: LineRange
  onCommit: (lineId: string, range: LineRange) => void
}) {
  const [minText, setMinText] = useState(String(range.min))
  const [maxText, setMaxText] = useState(String(range.max))
  const [seenMin, setSeenMin] = useState(range.min)
  const [seenMax, setSeenMax] = useState(range.max)
  if (range.min !== seenMin || range.max !== seenMax) {
    setSeenMin(range.min)
    setSeenMax(range.max)
    setMinText(String(range.min))
    setMaxText(String(range.max))
  }

  const commit = (nextMin: string, nextMax: string) => {
    if (nextMin.trim() === '' || nextMax.trim() === '') return
    const min = Number(nextMin)
    const max = Number(nextMax)
    if (!Number.isInteger(min) || !Number.isInteger(max)) return
    if (min < 0 || max > 127 || min > max) return
    onCommit(lineId, { min, max })
  }

  return (
    <li className="track-card prediction-line">
      <div className="track-card-head">
        <span className="track-swatch" style={{ background: color }} />
        {name}
      </div>
      <div className="prediction-range">
        <label>
          min
          <input
            type="number"
            min={0}
            max={127}
            step={1}
            value={minText}
            onChange={(e) => setMinText(e.target.value)}
            onBlur={() => commit(minText, maxText)}
          />
        </label>
        <label>
          max
          <input
            type="number"
            min={0}
            max={127}
            step={1}
            value={maxText}
            onChange={(e) => setMaxText(e.target.value)}
            onBlur={() => commit(minText, maxText)}
          />
        </label>
      </div>
    </li>
  )
}

export function PredictionPage() {
  const piece = usePieceStore((s) => s.piece)
  const activeTrackId = usePieceStore((s) => s.activeTrackId)
  const config = usePredictionConfigStore((s) => s.config)
  const setConfig = usePredictionConfigStore((s) => s.setConfig)
  const resetToDefaults = usePredictionConfigStore((s) => s.resetToDefaults)
  const [copyStatus, setCopyStatus] = useState<string | null>(null)

  const inferred = useMemo(
    () => tabInferredChord(piece, activeTrackId, config),
    [piece, activeTrackId, config],
  )
  const overrideActive = config.override !== null
  const overrideClasses = overrideActive ? uniquePitchClasses(config.override ?? []) : []

  const setHighlightMode = (highlightMode: HighlightMode) => {
    setConfig({ ...config, highlightMode })
  }

  const togglePitchClass = (pitchClass: number) => {
    const current = overrideActive ? overrideClasses : []
    const next = current.includes(pitchClass)
      ? current.filter((value) => value !== pitchClass)
      : [...current, pitchClass]
    setConfig({ ...config, override: uniquePitchClasses(next) })
  }

  const clearOverride = () => {
    setConfig({ ...config, override: null })
  }

  const setLineRange = (lineId: string, range: LineRange) => {
    setConfig({
      ...config,
      lineRanges: { ...config.lineRanges, [lineId]: range },
    })
  }

  const copyConfig = async () => {
    const ok = await copyPredictionConfig(config)
    setCopyStatus(ok ? 'Copied lineweaver-prediction.json.' : 'Copy failed.')
  }

  return (
    <div className="page page-settings page-predict">
      <h1>Predict</h1>

      <section>
        <h2>Chord</h2>
        {inferred === null ? (
          <p className="chord-inferred is-greyed">
            <span className="chord-label">inferred</span> none
          </p>
        ) : (
          <p className="chord-inferred is-greyed">
            <span className="chord-label">inferred</span> {formatPitchClasses(inferred)}
          </p>
        )}
        {overrideActive && (
          <p className="chord-active">
            <span className="chord-label">override</span> {formatPitchClasses(overrideClasses)}
          </p>
        )}
        <div className="pitch-class-row" role="group" aria-label="Chord override pitch classes">
          {PITCH_CLASSES.map((pitchClass) => {
            const on = overrideClasses.includes(pitchClass)
            return (
              <button
                key={pitchClass}
                type="button"
                className={on ? 'is-on' : undefined}
                aria-pressed={on}
                onClick={() => togglePitchClass(pitchClass)}
              >
                {pitchClass}
              </button>
            )
          })}
        </div>
        <div className="settings-row">
          <button type="button" onClick={clearOverride} disabled={!overrideActive}>
            Clear
          </button>
        </div>
      </section>

      <section>
        <h2>Highlight mode</h2>
        <div className="settings-row" role="group" aria-label="Highlight mode">
          <button
            type="button"
            className={config.highlightMode === 'allChords' ? 'is-on' : undefined}
            aria-pressed={config.highlightMode === 'allChords'}
            onClick={() => setHighlightMode('allChords')}
          >
            All chords
          </button>
          <button
            type="button"
            className={config.highlightMode === 'latestNext' ? 'is-on' : undefined}
            aria-pressed={config.highlightMode === 'latestNext'}
            onClick={() => setHighlightMode('latestNext')}
          >
            Latest+next
          </button>
        </div>
      </section>

      <section>
        <h2>Line range</h2>
        <ul className="track-list">
          {piece.tracks.map((track) => (
            <LineRangeFields
              key={track.id}
              lineId={track.id}
              name={track.name}
              color={track.color}
              range={lineRangeFor(config, track.id)}
              onCommit={setLineRange}
            />
          ))}
        </ul>
      </section>

      <section>
        <h2>Config</h2>
        <div className="settings-row">
          <button type="button" onClick={() => downloadPredictionConfig(config)}>
            Download
          </button>
          <button type="button" onClick={() => void copyConfig()}>
            Copy
          </button>
          <button type="button" onClick={resetToDefaults}>
            Reset to defaults
          </button>
        </div>
        {copyStatus && <p className="ai-status">{copyStatus}</p>}
      </section>
      <div className="settings-spacer" />
    </div>
  )
}
