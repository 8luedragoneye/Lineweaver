import { useRef } from 'react'
import { parsePieceJson } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function FileMenu() {
  const piece = usePieceStore((s) => s.piece)
  const setPiece = usePieceStore((s) => s.setPiece)
  const inputRef = useRef<HTMLInputElement>(null)

  const onLoadClick = () => inputRef.current?.click()

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const next = parsePieceJson(text)
      setPiece(next)
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load JSON')
    }
  }

  return (
    <div className="file-menu">
      <button type="button" onClick={onLoadClick}>
        Load JSON
      </button>
      <button type="button" onClick={() => downloadJson('lineweaver-piece.json', piece)}>
        Export JSON
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
