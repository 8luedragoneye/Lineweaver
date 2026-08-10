import { useEffect } from 'react'
import { FileMenu } from './components/FileMenu'
import { Transport } from './components/Transport'
import { TrackList } from './components/TrackList'
import { PianoRoll } from './components/PianoRoll'
import { AiPanel } from './components/AiPanel'
import { usePieceStore } from './store/pieceStore'
import './App.css'

export default function App() {
  const syncAudio = usePieceStore((s) => s.syncAudio)

  useEffect(() => {
    syncAudio()
  }, [syncAudio])

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <h1>Lineweaver</h1>
          <p>Independent lines — see, hear, shape, send to AI</p>
        </div>
        <FileMenu />
        <Transport />
      </header>
      <main className="app-main">
        <section className="app-roll">
          <PianoRoll />
        </section>
        <aside className="app-side">
          <TrackList />
          <AiPanel />
        </aside>
      </main>
    </div>
  )
}
