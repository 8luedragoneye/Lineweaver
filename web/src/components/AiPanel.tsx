import { useEffect, useMemo, useState } from 'react'
import systemPrompt from '../ai/systemPrompt.txt?raw'
import { aiAdapter, buildClipboardPayload, importFromAI } from '../ai/adapter'
import { PieceValidationError } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'

export function AiPanel() {
  const piece = usePieceStore((s) => s.piece)
  const setPiece = usePieceStore((s) => s.setPiece)
  const [instruction, setInstruction] = useState('')
  const [paste, setPaste] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    return aiAdapter.registerPanel({
      onOpen: (_piece, nextInstruction) => {
        setInstruction(nextInstruction)
        setWaiting(true)
        setStatus('Copy the payload into your AI chat, then paste the JSON reply below.')
        setError(null)
      },
    })
  }, [])

  const payload = useMemo(
    () => buildClipboardPayload(piece, instruction, systemPrompt),
    [piece, instruction],
  )

  const copyForAi = async () => {
    try {
      await navigator.clipboard.writeText(payload)
      setStatus('Copied. Paste into your AI chat, then paste the reply below.')
      setError(null)
    } catch {
      setError('Clipboard unavailable — select the payload text and copy manually.')
    }
  }

  const sendToAi = () => {
    setError(null)
    setStatus('Preparing AI request…')
    void aiAdapter
      .requestEvolution(piece, instruction)
      .then((next) => {
        setPiece(next)
        setPaste('')
        setWaiting(false)
        setStatus('Applied AI result.')
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.message === 'Superseded by a new AI request') return
        setWaiting(false)
        if (err instanceof Error && err.message !== 'Cancelled') {
          setError(err.message)
        }
      })
  }

  const applyPaste = () => {
    try {
      if (!window.confirm('Replace the current piece with the pasted AI JSON?')) {
        return
      }
      if (waiting) {
        aiAdapter.applyResult(paste)
      } else {
        const next = importFromAI(paste)
        setPiece(next)
        setStatus('Applied pasted JSON.')
      }
      setPaste('')
      setError(null)
    } catch (err) {
      const message =
        err instanceof PieceValidationError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Invalid AI JSON'
      setError(message)
    }
  }

  return (
    <div className="ai-panel">
      <h2>Send to AI</h2>
      <p className="ai-hint">
        Manual loop for now — copy payload to any chat model, paste JSON back. Transport is swappable later.
      </p>
      <label className="ai-label">
        Instruction
        <textarea
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          rows={3}
          placeholder="make the upper voice more decorative and let the bass migrate upward"
        />
      </label>
      <div className="ai-actions">
        <button type="button" onClick={sendToAi}>
          Send to AI
        </button>
        <button type="button" onClick={() => void copyForAi()}>
          Copy for AI
        </button>
      </div>
      <label className="ai-label">
        Payload preview
        <textarea className="ai-payload" value={payload} readOnly rows={8} />
      </label>
      <label className="ai-label">
        Paste AI JSON
        <textarea
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          rows={8}
          placeholder='{ "version": 1, ... }'
        />
      </label>
      <button type="button" onClick={applyPaste} disabled={!paste.trim()}>
        Apply AI JSON
      </button>
      {status && <p className="ai-status">{status}</p>}
      {error && <p className="ai-error">{error}</p>}
    </div>
  )
}
