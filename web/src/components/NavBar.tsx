import { PlayButton, ResetButton } from './Transport'

type Page = 'lines' | 'predict' | 'settings'

export function NavBar({
  page,
  onGo,
}: {
  page: Page
  onGo: (page: Page) => void
}) {
  return (
    <nav className="nav-bar">
      <button
        type="button"
        className={page === 'lines' ? 'is-active' : undefined}
        onClick={() => onGo('lines')}
      >
        Lines
      </button>
      <PlayButton className="nav-play" />
      <ResetButton className="nav-reset" />
      <button
        type="button"
        className={page === 'settings' ? 'is-active' : undefined}
        onClick={() => onGo('settings')}
      >
        Settings
      </button>
      <button
        type="button"
        className={page === 'predict' ? 'is-active' : undefined}
        onClick={() => onGo('predict')}
      >
        Predict
      </button>
    </nav>
  )
}
