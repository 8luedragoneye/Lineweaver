import { formatBeat } from '../audio/cord'
import { usePieceStore } from '../store/pieceStore'

export function PlayButton({ className }: { className?: string }) {
  const isPlaying = usePieceStore((s) => s.isPlaying)
  const cord = usePieceStore((s) => s.cord)
  const play = usePieceStore((s) => s.play)
  const pause = usePieceStore((s) => s.pause)

  return isPlaying ? (
    <button type="button" className={className} onClick={pause}>
      Pause
    </button>
  ) : (
    <button type="button" className={className} onClick={() => void play()}>
      {cord ? 'Play cord' : 'Play'}
    </button>
  )
}

export function ResetButton({ className }: { className?: string }) {
  const stop = usePieceStore((s) => s.stop)
  return (
    <button type="button" className={className} aria-label="Back to the start" onClick={stop}>
      Reset
    </button>
  )
}

export function CordButton() {
  const cord = usePieceStore((s) => s.cord)
  const setCord = usePieceStore((s) => s.setCord)
  if (!cord) return null
  return (
    <button
      type="button"
      className="toggle is-on cord-chip"
      onClick={() => setCord(null)}
      aria-label="Clear cord and play the whole piece"
    >
      Cord {formatBeat(cord.start)}–{formatBeat(cord.end)} ×
    </button>
  )
}

export function StopButton() {
  const stop = usePieceStore((s) => s.stop)
  return (
    <button type="button" onClick={stop}>
      Stop
    </button>
  )
}

export function LoopToggle() {
  const loop = usePieceStore((s) => s.loop)
  const setLoop = usePieceStore((s) => s.setLoop)
  return (
    <button
      type="button"
      className={`toggle${loop ? ' is-on' : ''}`}
      onClick={() => setLoop(!loop)}
    >
      Loop {loop ? 'on' : 'off'}
    </button>
  )
}

export function InstrumentSwitch() {
  const instrument = usePieceStore((s) => s.instrument)
  const setInstrument = usePieceStore((s) => s.setInstrument)

  return (
    <div className="settings-row" role="group" aria-label="Tone">
      <button
        type="button"
        className={instrument === 'organ' ? 'is-on' : undefined}
        aria-pressed={instrument === 'organ'}
        onClick={() => void setInstrument('organ')}
      >
        Organ
      </button>
      <button
        type="button"
        className={instrument === 'piano' ? 'is-on' : undefined}
        aria-pressed={instrument === 'piano'}
        onClick={() => void setInstrument('piano')}
      >
        Piano
      </button>
    </div>
  )
}

export function BpmControl() {
  const bpm = usePieceStore((s) => s.piece.bpm)
  const setBpm = usePieceStore((s) => s.setBpm)
  return (
    <div className="stepper">
      <span className="stepper-label">BPM</span>
      <button type="button" onClick={() => setBpm(bpm - 1)} aria-label="Slower">
        −
      </button>
      <input
        type="number"
        min={20}
        max={300}
        value={bpm}
        onChange={(e) => setBpm(Number(e.target.value))}
      />
      <button type="button" onClick={() => setBpm(bpm + 1)} aria-label="Faster">
        +
      </button>
    </div>
  )
}
