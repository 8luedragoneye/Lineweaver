import { useEffect, useState } from 'react'
import { NavBar } from './components/NavBar'
import { LinesPage } from './pages/LinesPage'
import { PredictionPage } from './pages/PredictionPage'
import { SettingsPage } from './pages/SettingsPage'
import { usePieceStore } from './store/pieceStore'
import { usePredictionConfigStore } from './store/predictionConfigStore'
import './App.css'

type Page = 'lines' | 'predict' | 'settings'

function readPage(): Page {
  const hash = location.hash.replace(/^#\/?/, '')
  if (hash === 'settings') return 'settings'
  if (hash === 'predict') return 'predict'
  return 'lines'
}

export default function App() {
  const syncAudio = usePieceStore((s) => s.syncAudio)
  const predictionConfigError = usePredictionConfigStore((s) => s.loadError)
  const [page, setPage] = useState<Page>(readPage)

  useEffect(() => {
    syncAudio()
  }, [syncAudio])

  useEffect(() => {
    const onHash = () => setPage(readPage())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = (next: Page) => {
    const hash = next === 'settings' ? '#/settings' : next === 'predict' ? '#/predict' : '#/'
    if (location.hash !== hash) location.hash = hash
    else setPage(next)
  }

  return (
    <div className="app">
      {predictionConfigError && <p className="config-error">{predictionConfigError}</p>}
      {page === 'settings' ? <SettingsPage /> : page === 'predict' ? <PredictionPage /> : <LinesPage />}
      <NavBar page={page} onGo={go} />
    </div>
  )
}
