import { AiPanel } from '../components/AiPanel'
import { FileMenu } from '../components/FileMenu'
import { TrackList } from '../components/TrackList'
import { BpmControl, CordButton, InstrumentSwitch, LoopToggle, StopButton } from '../components/Transport'

export function SettingsPage() {
  return (
    <div className="page page-settings">
      <h1>Settings</h1>
      <section>
        <h2>Playback</h2>
        <InstrumentSwitch />
        <div className="settings-row">
          <LoopToggle />
          <StopButton />
          <CordButton />
        </div>
        <BpmControl />
      </section>
      <section>
        <h2>Lines</h2>
        <TrackList />
      </section>
      <section>
        <h2>File</h2>
        <FileMenu />
      </section>
      <section>
        <h2>Ask AI</h2>
        <AiPanel />
      </section>
      <div className="settings-spacer" />
    </div>
  )
}
