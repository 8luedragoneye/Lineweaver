import { usePieceStore } from '../store/pieceStore'

export function TrackList() {
  const tracks = usePieceStore((s) => s.piece.tracks)
  const setTrackMute = usePieceStore((s) => s.setTrackMute)
  const setTrackSolo = usePieceStore((s) => s.setTrackSolo)
  const transposeTrack = usePieceStore((s) => s.transposeTrack)

  return (
    <div className="track-list">
      <h2>Tracks</h2>
      <ul>
        {tracks.map((track) => (
          <li key={track.id} className="track-row">
            <span className="track-swatch" style={{ background: track.color }} />
            <span className="track-name">{track.name}</span>
            <label>
              <input
                type="checkbox"
                checked={track.muted}
                onChange={(e) => setTrackMute(track.id, e.target.checked)}
              />
              M
            </label>
            <label>
              <input
                type="checkbox"
                checked={track.solo}
                onChange={(e) => setTrackSolo(track.id, e.target.checked)}
              />
              S
            </label>
            <div className="track-transpose">
              <button type="button" title="Transpose down" onClick={() => transposeTrack(track.id, -1)}>
                −
              </button>
              <button type="button" title="Transpose up" onClick={() => transposeTrack(track.id, 1)}>
                +
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
