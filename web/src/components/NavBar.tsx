import { PlayButton } from './Transport'

type Page = 'lines' | 'settings'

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
      <button
        type="button"
        className={page === 'settings' ? 'is-active' : undefined}
        onClick={() => onGo('settings')}
      >
        Settings
      </button>
    </nav>
  )
}
