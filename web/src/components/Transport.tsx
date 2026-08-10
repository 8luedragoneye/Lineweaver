import { usePieceStore } from '../store/pieceStore'

export function Transport() {
  const bpm = usePieceStore((s) => s.piece.bpm)
  const loop = usePieceStore((s) => s.loop)
  const isPlaying = usePieceStore((s) => s.isPlaying)
  const setBpm = usePieceStore((s) => s.setBpm)
  const setLoop = usePieceStore((s) => s.setLoop)
  const play = usePieceStore((s) => s.play)
  const pause = usePieceStore((s) => s.pause)
  const stop = usePieceStore((s) => s.stop)

  return (
    <div className="transport">
      {isPlaying ? (
        <button type="button" onClick={pause}>
          Pause
        </button>
      ) : (
        <button type="button" onClick={() => void play()}>
          Play
        </button>
      )}
      <button type="button" onClick={stop}>
        Stop
      </button>
      <label className="transport-loop">
        <input
          type="checkbox"
          checked={loop}
          onChange={(e) => setLoop(e.target.checked)}
        />
        Loop
      </label>
      <label className="transport-bpm">
        BPM
        <input
          type="number"
          min={20}
          max={300}
          value={bpm}
          onChange={(e) => setBpm(Number(e.target.value))}
        />
      </label>
    </div>
  )
}
