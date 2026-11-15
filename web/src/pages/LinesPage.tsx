import { PianoRoll } from '../components/PianoRoll'
import { SingButton } from '../components/SingButton'
import { CordButton } from '../components/Transport'
import { usePieceStore } from '../store/pieceStore'

export function LinesPage() {
  const tracks = usePieceStore((s) => s.piece.tracks)
  const activeTrackId = usePieceStore((s) => s.activeTrackId)
  const selected = usePieceStore((s) => s.selected)
  const setActiveTrackId = usePieceStore((s) => s.setActiveTrackId)
  const deleteSelected = usePieceStore((s) => s.deleteSelected)
  const cord = usePieceStore((s) => s.cord)

  return (
    <div className="page page-lines">
      <PianoRoll />
      <div className="lines-tools">
        <SingButton />
        {tracks.map((track) => (
          <button
            key={track.id}
            type="button"
            className={`line-chip${track.id === activeTrackId ? ' is-active' : ''}`}
            onClick={() => setActiveTrackId(track.id)}
          >
            <span className="track-swatch" style={{ background: track.color }} />
            {track.name}
          </button>
        ))}
        {selected && (
          <button type="button" className="danger" onClick={deleteSelected}>
            Delete
          </button>
        )}
        {cord ? (
          <CordButton />
        ) : (
          <p className="cord-hint">Drag the beat numbers to play a cord. Double-click the beat numbers to hold the tones there until pause.</p>
        )}
      </div>
    </div>
  )
}
