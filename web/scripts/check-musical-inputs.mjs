/**
 * Done-test assertions for the musical-inputs phase.
 * Run from the repo root:
 *   node --experimental-strip-types web/scripts/check-musical-inputs.mjs
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

register('./ts-resolve.mjs', pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), './')))

const { parsePiece, clonePiece } = await import('../src/types/piece.ts')
const { createDefaultPredictionConfig, lineRangeFor } = await import('../src/types/predictionConfig.ts')
const {
  inferredChordAt,
  isUsableChord,
  modeAPositions,
  modeBPosition,
  noteCoversBeat,
  predictionInputs,
  previousChordAt,
  previousPitchOnLine,
  scorerInputsAt,
  soundingPitchesAt,
} = await import('../src/prediction/musicalInputs.ts')

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const demo = parsePiece(JSON.parse(readFileSync(join(root, 'src/sample/demo.json'), 'utf8')))

let failed = 0
let passed = 0

function assert(name, condition, detail = '') {
  if (condition) {
    passed += 1
    return
  }
  failed += 1
  console.error(`FAIL ${name}${detail ? `: ${detail}` : ''}`)
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

function pitches(sounding) {
  return sounding.map((entry) => entry.pitch)
}

function pieceFrom(tracks) {
  return parsePiece({ version: 1, bpm: 96, tracks })
}

function line(id, notes, flags = {}) {
  return {
    id,
    name: id,
    color: '#888888',
    muted: flags.muted ?? false,
    solo: flags.solo ?? false,
    notes,
  }
}

function note(id, pitch, start, duration, velocity = 0.8) {
  return { id, pitch, start, duration, velocity }
}

const defaults = createDefaultPredictionConfig()

// Closed interval, including demo beat 1.
assert('closed start', noteCoversBeat(note('n', 60, 1, 1), 1))
assert('closed end', noteCoversBeat(note('n', 60, 1, 1), 2))
assert('open after end', !noteCoversBeat(note('n', 60, 1, 1), 2.25))
assert(
  'demo beat 1 upper covers u1 and u2',
  demo.tracks[0].notes.filter((n) => noteCoversBeat(n, 1)).map((n) => n.id).join(',') === 'u1,u2',
)

const demoUpperBeat1 = scorerInputsAt(demo, 't1', 1, defaults)
assert('demo beat 1 excludes target pitches', same(pitches(demoUpperBeat1.soundingPitches), [64, 48]))
assert('demo beat 1 inferred chord', same(demoUpperBeat1.inferredChord, [0, 4]))
assert('demo beat 1 usable chord', demoUpperBeat1.usableChord === true)
assert(
  'demo beat 1 covering u1 is current, not previous',
  demoUpperBeat1.previousTargetPitch === null,
)
assert(
  'demo beat 1.25 previous is ended u1',
  scorerInputsAt(demo, 't1', 1.25, defaults).previousTargetPitch === 72,
)
assert('demo beat 1 previous chord', same(demoUpperBeat1.previousChord, [0, 4]))
assert('demo default range t1', same(demoUpperBeat1.targetRange, { min: 48, max: 72 }))
assert(
  'demo default ranges every line',
  same(demoUpperBeat1.lineRanges, {
    t1: { min: 48, max: 72 },
    t2: { min: 48, max: 72 },
    t3: { min: 48, max: 72 },
  }),
)

const demoMiddleBeat1 = scorerInputsAt(demo, 't2', 1, defaults)
assert(
  'demo beat 1 middle target hears upper boundary pair and bass',
  same(pitches(demoMiddleBeat1.soundingPitches), [72, 74, 48]),
)
assert('demo beat 1 middle inferred chord', same(demoMiddleBeat1.inferredChord, [0, 2]))
assert(
  'demo beat 1 middle covering note is current, not previous',
  demoMiddleBeat1.previousTargetPitch === null,
)

// Mute / solo.
const mutedBass = clonePiece(demo)
mutedBass.tracks[2].muted = true
const mutedInputs = scorerInputsAt(mutedBass, 't1', 0, defaults)
assert('muted bass omitted', same(pitches(mutedInputs.soundingPitches), [64]))
assert('one remaining pitch is not a usable chord', mutedInputs.usableChord === false)
assert('one remaining pitch is not silence', mutedInputs.completeSilence === false)

const soloMiddle = clonePiece(demo)
soloMiddle.tracks[1].solo = true
const soloInputs = scorerInputsAt(soloMiddle, 't1', 0, defaults)
assert('solo keeps only solo non-target lines', same(pitches(soloInputs.soundingPitches), [64]))

const onlyTargetSolo = clonePiece(demo)
onlyTargetSolo.tracks[0].solo = true
const silentSolo = scorerInputsAt(onlyTargetSolo, 't1', 0, defaults)
assert('solo target excludes every other line', silentSolo.completeSilence === true)
assert('silence after target exclusion has no inferred chord', same(silentSolo.inferredChord, []))

// Overlap: both pitches on one line enter the chord.
const overlap = pieceFrom([
  line('a', [note('a1', 60, 0, 2), note('a2', 64, 0.5, 2)]),
  line('b', [note('b1', 67, 0, 2)]),
])
const overlapInputs = scorerInputsAt(overlap, 'b', 1, defaults)
assert('overlap both pitches enter', same(pitches(overlapInputs.soundingPitches), [60, 64]))
assert(
  'overlap covering target note is current, not previous',
  overlapInputs.previousTargetPitch === null,
)

const overlapPrev = pieceFrom([
  line('a', [note('a1', 60, 0, 4)]),
  line('b', [note('b1', 50, 0, 1), note('b2', 52, 0.5, 2), note('b3', 55, 1.5, 1)]),
])
assert(
  'overlap previous skips the covering note and uses the earlier ended note',
  previousPitchOnLine(overlapPrev.tracks[1], 1.5) === 50,
)
assert(
  'covering note is current, not previous',
  scorerInputsAt(overlapPrev, 'b', 1.5, defaults).previousTargetPitch === 50,
)

// Rest: previous is the last note that ended, even if it ended earlier.
const restPiece = pieceFrom([
  line('a', [note('a1', 60, 0, 0.5), note('a2', 62, 3, 1)]),
  line('b', [note('b1', 48, 0, 4)]),
])
assert('rest previous is last ended note', previousPitchOnLine(restPiece.tracks[0], 2) === 60)

// Duplicate pitches.
const dupLoud = pieceFrom([
  line('a', [note('a1', 60, 0, 2, 0.4)]),
  line('b', [note('b1', 60, 0, 2, 0.9)]),
  line('c', []),
])
const dupLoudSounding = soundingPitchesAt(dupLoud, 0, 'c')
assert('duplicate keeps louder velocity', dupLoudSounding.length === 1 && dupLoudSounding[0].velocity === 0.9)
assert('duplicate louder note id', dupLoudSounding[0].noteId === 'b1')

const dupEqual = pieceFrom([
  line('a', [note('a1', 60, 0, 2, 0.8)]),
  line('b', [note('b1', 60, 0, 2, 0.8)]),
  line('c', []),
])
const dupEqualSounding = soundingPitchesAt(dupEqual, 0, 'c')
assert('equal velocity keeps first in track order', dupEqualSounding[0].noteId === 'a1')

const dupSameLine = pieceFrom([
  line('a', [note('a1', 60, 0, 2, 0.8), note('a2', 60, 0, 2, 0.8)]),
  line('b', []),
])
assert('equal velocity same line keeps first note order', soundingPitchesAt(dupSameLine, 0, 'b')[0].noteId === 'a1')

// Silence, one pitch class, two pitch classes that are not a named triad.
const octaveClass = pieceFrom([
  line('a', [note('a1', 60, 0, 1)]),
  line('b', [note('b1', 72, 0, 1)]),
  line('c', [note('c1', 48, 0, 1)]),
])
const octaveInputs = scorerInputsAt(octaveClass, 'c', 0, defaults)
assert('same pitch class in octaves remains two pitches', octaveInputs.remainingPitchCount === 2)
assert('one remaining pitch class', same(octaveInputs.remainingPitchClasses, [0]))
assert('one pitch class is not a usable chord', octaveInputs.usableChord === false)
assert('isUsableChord rejects one class', isUsableChord([0]) === false)

const dyad = pieceFrom([
  line('a', [note('a1', 60, 0, 1)]),
  line('b', [note('b1', 62, 0, 1)]),
  line('c', []),
])
const dyadInputs = scorerInputsAt(dyad, 'c', 0, defaults)
assert('two pitch classes that are not a triad', same(dyadInputs.remainingPitchClasses, [0, 2]))
assert('two remaining pitch classes are a usable chord', dyadInputs.usableChord === true)

const mutedAllOthers = clonePiece(demo)
mutedAllOthers.tracks[1].muted = true
mutedAllOthers.tracks[2].muted = true
assert('silence after mute and target exclusion', scorerInputsAt(mutedAllOthers, 't1', 0, defaults).completeSilence)

// Override replaces inferred chord; other inputs stay from notes.
const overrideConfig = { ...defaults, override: [1, 5] }
const overrideInputs = scorerInputsAt(demo, 't1', 0, overrideConfig)
assert('override replaces current chord', same(overrideInputs.currentChord, [1, 5]))
assert('override keeps inferred chord', same(overrideInputs.inferredChord, [0, 4]))
assert('override keeps sounding set', same(pitches(overrideInputs.soundingPitches), [64, 48]))
assert('override keeps previous chord from notes', same(overrideInputs.previousChord, null))

const overrideSilence = scorerInputsAt(mutedAllOthers, 't1', 0, overrideConfig)
assert('override supplies chord in silence', same(overrideSilence.currentChord, [1, 5]))
assert('override does not invent sounding pitches', overrideSilence.completeSilence === true)

// Previous-chord search from a known mode position, skipping a silent gap.
const gap = pieceFrom([
  line('a', [note('a1', 60, 0, 0.5)]),
  line('b', [note('b1', 64, 2, 1)]),
  line('c', [note('c1', 72, 3, 1)]),
])
assert('previous chord skips silent grids', same(previousChordAt(gap, 2, 'c'), [0]))
assert('previous chord absent at first sounding', previousChordAt(gap, 0, 'c') === null)
assert('previous chord at later mode position', same(previousChordAt(gap, 3, 'c'), [4]))
const gapTargetNotesIgnored = pieceFrom([
  line('a', [note('a1', 60, 0, 0.5)]),
  line('c', [note('c1', 72, 1, 1), note('c2', 74, 3, 1)]),
])
assert(
  'previous chord search ignores target notes',
  same(previousChordAt(gapTargetNotesIgnored, 3, 'c'), [0]),
)

// Inputs at mode position, not playhead. A different beat is a different input.
const atMode = scorerInputsAt(demo, 't1', 0, defaults)
const atPlayheadLike = scorerInputsAt(demo, 't1', 3, defaults)
assert('mode position 0 differs from beat 3', !same(atMode.inferredChord, atPlayheadLike.inferredChord))
assert('beat 3 previous chord uses grid before 3', same(atPlayheadLike.previousChord, [5, 9]))

// Mode A: pitch-class harmony change, first grid, octave transpose, override beat 0.
const modeAUpper = modeAPositions(demo, 't1', null)
assert('mode A first grid counts when non-target notes sound', modeAUpper[0] === 0)
assert('mode A beat 1 is not a change for upper target', !modeAUpper.includes(1))
assert('mode A includes closed-interval join at beat 2', modeAUpper.includes(2))
assert('mode A includes change after join at 2.25', modeAUpper.includes(2.25))

const onlyTargetNotes = pieceFrom([
  line('a', [note('a1', 60, 0, 2)]),
  line('b', []),
])
assert('first grid ignored when only target notes sound', same(modeAPositions(onlyTargetNotes, 'a', null), []))
assert(
  'override with no mode A change evaluates at beat 0',
  same(modeAPositions(onlyTargetNotes, 'a', [0, 4, 7]), [0]),
)

const emptyOthersMuted = clonePiece(demo)
emptyOthersMuted.tracks[1].muted = true
emptyOthersMuted.tracks[2].muted = true
assert(
  'first grid ignored when mute leaves no non-target note',
  !modeAPositions(emptyOthersMuted, 't1', null).includes(0),
)

const octave = clonePiece(demo)
for (const n of octave.tracks[1].notes) n.pitch += 12
assert(
  'octave transpose alone does not create a mode A change point',
  same(modeAPositions(octave, 't1', null), modeAUpper),
)
assert(
  'octave transpose keeps pitch-class harmony',
  same(inferredChordAt(octave, 0, 't1'), inferredChordAt(demo, 0, 't1')),
)

const modeAConfig = { ...defaults, highlightMode: 'allChords' }
const modeASet = predictionInputs(demo, 't1', modeAConfig)
assert('mode A considers every change position together', same(modeASet.positions, modeAUpper))
assert('each mode A position has its own previous chord slot', modeASet.inputs.length === modeAUpper.length)
const atTwo = modeASet.inputs.find((entry) => entry.evaluationBeat === 2)
const atTwoQuarter = modeASet.inputs.find((entry) => entry.evaluationBeat === 2.25)
assert('mode A position 2 previous chord', same(atTwo.previousChord, [0, 4]))
assert('mode A position 2.25 previous chord is the join at 2', same(atTwoQuarter.previousChord, [0, 4, 5, 9]))
assert(
  'mode A previous chords are not shared blindly',
  !same(atTwo.previousChord, atTwoQuarter.previousChord),
)

const overrideModeA = predictionInputs(onlyTargetNotes, 'a', { ...modeAConfig, override: [0, 4, 7] })
assert('override mode A beat 0 position', same(overrideModeA.positions, [0]))
assert('override mode A current chord', same(overrideModeA.inputs[0].currentChord, [0, 4, 7]))
assert('override mode A previous target absent', overrideModeA.inputs[0].previousTargetPitch === null)

// Mode B Latest, off-grid snap, no-note case, no playhead.
const latestUpper = modeBPosition(demo, 't1')
assert('mode B latest upper is last start 7', latestUpper?.latestBeat === 7)
assert('mode B next starts after latest end', latestUpper?.nextStartBeat === 8.25)

const offGrid = pieceFrom([
  line('a', [note('a1', 60, 0, 1), note('a2', 62, 1.1, 0.4)]),
  line('b', [note('b1', 48, 0, 3)]),
])
assert('off-grid latest start uses grid directly before', modeBPosition(offGrid, 'a')?.latestBeat === 1)
assert(
  'mode B inputs use latest grid, not playhead beat 0',
  predictionInputs(offGrid, 'a', defaults).inputs[0].evaluationBeat === 1,
)

const noNotes = pieceFrom([
  line('a', []),
  line('b', [note('b1', 48, 0, 2)]),
])
assert('mode B no note has no evaluation position', modeBPosition(noNotes, 'a') === null)
assert(
  'mode B no note stays empty even with override',
  same(predictionInputs(noNotes, 'a', { ...defaults, override: [0, 4, 7] }).positions, []),
)

const modeBDemo = predictionInputs(demo, 't1', defaults)
assert('default latestNext uses mode B', modeBDemo.highlightMode === 'latestNext')
assert('mode B returns only latest', same(modeBDemo.positions, [7]))
assert('mode B latest inferred chord', same(modeBDemo.inputs[0].inferredChord, [0, 4]))

// Other-line previous pitches, custom min/max, missing id default.
const ranged = {
  ...defaults,
  lineRanges: { t1: { min: 50, max: 70 }, gone: { min: 10, max: 20 } },
}
const rangedInputs = scorerInputsAt(demo, 't1', 0, ranged)
assert('configured min max for t1', same(rangedInputs.targetRange, { min: 50, max: 70 }))
assert('missing line id uses default', same(rangedInputs.lineRanges.t2, { min: 48, max: 72 }))
assert('lineRangeFor matches missing id default', same(lineRangeFor(ranged, 't3'), { min: 48, max: 72 }))
assert('other line previous at beat 0 absent', rangedInputs.previousPitchesByLine.t2 === null)
assert(
  'other line previous at beat 3 skips the covering middle note',
  scorerInputsAt(demo, 't1', 3, defaults).previousPitchesByLine.t2 === 64,
)

// Functions do not write notes or change the piece.
const frozen = JSON.stringify(demo)
const before = clonePiece(demo)
predictionInputs(before, 't1', modeAConfig)
scorerInputsAt(before, 't2', 1, defaults)
modeAPositions(before, 't1', [0])
modeBPosition(before, 't1')
assert('piece json unchanged', JSON.stringify(before) === frozen)
assert('demo module fixture unchanged', JSON.stringify(demo) === frozen)

if (failed > 0) {
  console.error(`${failed} failed, ${passed} passed`)
  process.exit(1)
}
console.log(`${passed} passed`)
