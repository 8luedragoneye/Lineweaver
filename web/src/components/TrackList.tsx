import { useState } from 'react'
import { copyText, downloadJson, slugFilename } from '../file/download'
import { MAX_TRACKS, pieceFromTrack } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'

export function TrackList() {
  const piece = usePieceStore((s) => s.piece)
  const tracks = piece.tracks
  const setTrackMute = usePieceStore((s) => s.setTrackMute)
  const setTrackSolo = usePieceStore((s) => s.setTrackSolo)
  const transposeTrack = usePieceStore((s) => s.transposeTrack)
  const addTrack = usePieceStore((s) => s.addTrack)
  const removeTrack = usePieceStore((s) => s.removeTrack)
  const [textId, setTextId] = useState<string | null>(null)

  const trackJson = (trackId: string) => {
    const track = tracks.find((t) => t.id === trackId)
    if (!track) return ''
    return JSON.stringify(pieceFromTrack(piece, track), null, 2)
  }

  const exportFile = (trackId: string) => {
    const track = tracks.find((t) => t.id === trackId)
    if (!track) return
    downloadJson(`lineweaver-${slugFilename(track.name)}.json`, pieceFromTrack(piece, track))
  }

  const showText = (trackId: string) => {
    setTextId((id) => (id === trackId ? null : trackId))
  }

  const copyTrack = async (trackId: string) => {
    const json = trackJson(trackId)
    setTextId(trackId)
    await copyText(json)
  }

  const onRemove = (trackId: string, name: string) => {
    if (tracks.length <= 1) return
    if (!window.confirm(`Delete the ${name} line?`)) return
    if (textId === trackId) setTextId(null)
    removeTrack(trackId)
  }

  return (
    <div className="track-list-wrap">
      <ul className="track-list">
        {tracks.map((track) => (
          <li key={track.id} className="track-card">
            <div className="track-card-head">
              <span className="track-swatch" style={{ background: track.color }} />
              <span className="track-name">{track.name}</span>
            </div>
            <div className="track-card-actions">
              <button
                type="button"
                className={track.muted ? 'is-on' : undefined}
                onClick={() => setTrackMute(track.id, !track.muted)}
              >
                Mute
              </button>
              <button
                type="button"
                className={track.solo ? 'is-on' : undefined}
                onClick={() => setTrackSolo(track.id, !track.solo)}
              >
                Solo
              </button>
              <button type="button" onClick={() => transposeTrack(track.id, -1)}>
                −
              </button>
              <button type="button" onClick={() => transposeTrack(track.id, 1)}>
                +
              </button>
              <button type="button" onClick={() => exportFile(track.id)}>
                Save file
              </button>
              <button
                type="button"
                className={textId === track.id ? 'is-on' : undefined}
                onClick={() => showText(track.id)}
              >
                JSON
              </button>
              <button
                type="button"
                className="danger"
                disabled={tracks.length <= 1}
                onClick={() => onRemove(track.id, track.name)}
              >
                Delete
              </button>
            </div>
            {textId === track.id && (
              <div className="json-io">
                <textarea
                  className="json-field"
                  readOnly
                  rows={6}
                  value={trackJson(track.id)}
                  spellCheck={false}
                />
                <button type="button" onClick={() => void copyTrack(track.id)}>
                  Copy
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="add-line"
        disabled={tracks.length >= MAX_TRACKS}
        onClick={addTrack}
      >
        Add line
      </button>
    </div>
  )
}
