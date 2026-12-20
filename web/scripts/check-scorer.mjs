/**
 * Done-test assertions for the scorer phase.
 * Run from the repo root:
 *   node --experimental-strip-types web/scripts/check-scorer.mjs
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

register('./ts-resolve.mjs', pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), './')))

const { parsePiece, clonePiece } = await import('../src/types/piece.ts')
const { createDefaultPredictionConfig, DEFAULT_PREDICTION_WEIGHTS } = await import(
  '../src/types/predictionConfig.ts'
)
const { predictionInputs, previousPitchOnLine, scorerInputsAt } = await import(
  '../src/prediction/musicalInputs.ts'
)
const { goodNotes, scoreCandidates, scoreInputPositions } = await import(
  '../src/prediction/scorer.ts'
)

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

function scoreOf(ranked, pitch) {
  return ranked.find((entry) => entry.pitch === pitch)?.score
}

function pitchesOf(ranked) {
  return ranked.map((entry) => entry.pitch)
}

function withWeights(config, patch) {
  return { ...config, weights: { ...config.weights, ...patch } }
}

const defaults = createDefaultPredictionConfig()
const weights = defaults.weights

assert('default chord tone weight', weights.chordTone === 50)
assert('default good vertical weight', weights.goodVertical === 12)
assert('default mild vertical weight', weights.mildVertical === 0)
assert('default dissonant vertical weight', weights.dissonantVertical === -20)
assert('default unison weight', weights.unison === 12)
assert('default perfect fourth weight', weights.perfectFourth === 4)
assert('default major second minor seventh weight', weights.majorSecondMinorSeventh === 0)
assert('default other unnamed weight', weights.otherUnnamedIntervals === 0)
assert('default parallel weight', weights.parallelFifthsOctaves === 0)
assert('default melodic step weight', weights.melodicStep === 15)
assert('default melodic third fourth weight', weights.melodicThirdFourth === 6)
assert('default larger leap weight', weights.largerLeap === -8)
assert('default previous chord weight', weights.previousChordResolution === 8)
assert(
  'defaults match recorded starting weights',
  same(weights, DEFAULT_PREDICTION_WEIGHTS),
)

const rankedFixture = pieceFrom([
  line('target', [note('p', 62, 0, 0.5)]),
  line('other', [note('o', 64, 0, 4)]),
])
const rankedConfig = {
  ...defaults,
  override: [0, 4, 7],
  lineRanges: { target: { min: 60, max: 67 } },
}
const rankedInputs = scorerInputsAt(rankedFixture, 'target', 1, rankedConfig)
assert('fixture previous target is 62', rankedInputs.previousTargetPitch === 62)
assert('fixture sounding pitch is 64', same(rankedInputs.soundingPitches.map((e) => e.pitch), [64]))
assert('fixture previous chord from earlier sounding', same(rankedInputs.previousChord, [4]))
assert('override supplies current chord', same(rankedInputs.currentChord, [0, 4, 7]))

const ranked = scoreCandidates(rankedInputs, weights)
assert('range limits candidates to min and max', same(pitchesOf(ranked).slice().sort((a, b) => a - b), [60, 61, 62, 63, 64, 65, 66, 67]))
assert('every candidate is inside the range', ranked.every((entry) => entry.pitch >= 60 && entry.pitch <= 67))

// Hand scores against sounding 64, previous 62, override C-E-G, previous chord [4].
// 60: chord 50 + M3 12 + step 15 + not previous chord 0 = 77
// 64: chord 50 + unison 12 + step 15 + previous chord 8 = 85
// 67: chord 50 + m3 12 + third/fourth 6 + not previous 0 = 68
// 61: m3 12 + step 15 = 27
// 62: M2 0 + repeat 15 = 15
// 66: M2 0 + third/fourth 6 = 6
// 63: m2 -20 + step 15 = -5
// 65: m2 -20 + third/fourth 6 = -14
assert('score 60', scoreOf(ranked, 60) === 77)
assert('score 64 includes previous-chord membership', scoreOf(ranked, 64) === 85)
assert('score 67', scoreOf(ranked, 67) === 68)
assert('score 61 perfect third vertical', scoreOf(ranked, 61) === 27)
assert('score 62 major second is 0 vertical', scoreOf(ranked, 62) === 15)
assert('score 66', scoreOf(ranked, 66) === 6)
assert('score 63 dissonant minor second', scoreOf(ranked, 63) === -5)
assert('score 65', scoreOf(ranked, 65) === -14)
assert(
  'order is best to worst with lower MIDI tie-break',
  same(pitchesOf(ranked), [64, 60, 67, 61, 62, 66, 63, 65]),
)
assert('tied scores prefer the lower MIDI number', ranked[0].pitch === 64 && ranked[1].pitch === 60)

const good = goodNotes(ranked)
assert('positive best keeps pitches at least 70 percent of best', same(pitchesOf(good), [64, 60, 67]))
assert('70 percent of 85 is 59.5, so 61 is excluded', !pitchesOf(good).includes(61))

const customRange = scorerInputsAt(rankedFixture, 'target', 1, {
  ...rankedConfig,
  lineRanges: { target: { min: 61, max: 63 } },
})
const customRanked = scoreCandidates(customRange, weights)
assert('custom range returns only 61 through 63', same(pitchesOf(customRanked).slice().sort((a, b) => a - b), [61, 62, 63]))

// Scale tone that is not a chord tone gets no scale bonus.
assert('non-chord scale tone has no scale bonus', scoreOf(ranked, 62) === 15)

// No separate lower-voice preference: a low root is scored only by the recorded factors.
const lowFixture = pieceFrom([
  line('target', [note('p', 50, 0, 0.5)]),
  line('other', [note('o', 55, 0, 4)]),
])
const lowConfig = {
  ...defaults,
  override: [0, 4, 7],
  lineRanges: { target: { min: 48, max: 52 } },
}
const lowInputs = scorerInputsAt(lowFixture, 'target', 1, lowConfig)
const lowRanked = scoreCandidates(lowInputs, weights)
// 48 C vs 55: P5 12 + step 15 + chord 50 = 77. Previous chord [7] does not add +8.
// 52 E vs 55: m3 12 + step 15 + chord 50 = 77. Tie prefers the lower MIDI number.
assert('low root has no extra lower-voice bonus', scoreOf(lowRanked, 48) === 77)
assert('equal low scores still prefer the lower MIDI number', lowRanked[0].pitch === 48)

// Leading tone and chordal seventh are skipped: membership is the only previous-chord test.
const leadingFixture = pieceFrom([
  line('target', [note('p', 60, 0, 0.5)]),
  line('other', [note('b', 71, 0, 0.5), note('c', 64, 1, 2)]),
])
const leadingConfig = {
  ...defaults,
  override: [0, 4, 7],
  lineRanges: { target: { min: 60, max: 60 } },
}
const leadingInputs = scorerInputsAt(leadingFixture, 'target', 1, leadingConfig)
assert('leading fixture previous chord is the earlier B', same(leadingInputs.previousChord, [11]))
const leadingRanked = scoreCandidates(leadingInputs, weights)
// 60 vs sounding 64: M3 12; previous 60 distance 0 +15; chord 50; class 0 not in previous chord [11]
assert('leading-tone resolution adds no extra bonus', scoreOf(leadingRanked, 60) === 77)

const seventhFixture = pieceFrom([
  line('target', [note('p', 60, 0, 0.5)]),
  line('other', [note('s', 70, 0, 0.5), note('c', 64, 1, 2)]),
])
const seventhConfig = {
  ...defaults,
  override: [0, 4, 7],
  lineRanges: { target: { min: 69, max: 69 } },
}
const seventhInputs = scorerInputsAt(seventhFixture, 'target', 1, seventhConfig)
assert('seventh fixture previous chord is the earlier Bb', same(seventhInputs.previousChord, [10]))
const seventhRanked = scoreCandidates(seventhInputs, weights)
// 69 vs 64: P4 +4; previous 60 distance 9 leap -8; class 9 not chord; class 9 not previous chord
assert('chordal-seventh resolution adds no extra bonus', scoreOf(seventhRanked, 69) === -4)

// Chord-tone bonus only for a usable chord or an active override.
const oneClass = pieceFrom([
  line('a', [note('a1', 60, 0, 2)]),
  line('b', [note('b1', 72, 0, 2)]),
  line('target', [note('t', 64, 0, 0.5)]),
])
const oneClassConfig = {
  ...defaults,
  lineRanges: { target: { min: 60, max: 64 } },
}
const oneClassInputs = scorerInputsAt(oneClass, 'target', 1, oneClassConfig)
assert('one remaining pitch class is not usable', oneClassInputs.usableChord === false)
assert('one remaining pitch class has no override', oneClassInputs.override === null)
const oneClassRanked = scoreCandidates(oneClassInputs, weights)
// 60 vs 60 and 72: unison 12 + octave/unison 12; previous 64 distance 4 +6; no chord bonus
assert('no chord-tone bonus for one remaining pitch class', scoreOf(oneClassRanked, 60) === 38)
assert('non-member also has no chord-tone bonus', scoreOf(oneClassRanked, 64) === 39)

const overrideOne = scorerInputsAt(oneClass, 'target', 1, { ...oneClassConfig, override: [0] })
const overrideOneRanked = scoreCandidates(overrideOne, weights)
assert('active override applies chord-tone bonus', scoreOf(overrideOneRanked, 60) === 88)

const usable = pieceFrom([
  line('a', [note('a1', 60, 0, 2)]),
  line('b', [note('b1', 64, 0, 2)]),
  line('target', [note('t', 67, 0, 0.5)]),
])
const usableInputs = scorerInputsAt(usable, 'target', 1, {
  ...defaults,
  lineRanges: { target: { min: 60, max: 60 } },
})
assert('two pitch classes are a usable chord', usableInputs.usableChord === true)
const usableRanked = scoreCandidates(usableInputs, weights)
// 60 vs 60 unison 12 and vs 64 M3 12; previous 67 distance 7 leap -8; chord 50; previous chord [0,4] membership +8
assert('usable chord applies chord-tone bonus', scoreOf(usableRanked, 60) === 74)

// +8 applies to a non-chord pitch that belongs to the previous chord, and not when there is no previous chord.
const prevMember = pieceFrom([
  line('target', [note('p', 62, 0, 0.5)]),
  line('other', [note('d', 62, 0, 0.5), note('e', 64, 1, 2)]),
])
const prevConfig = {
  ...defaults,
  override: [0, 4, 7],
  lineRanges: { target: { min: 62, max: 62 } },
}
const prevInputs = scorerInputsAt(prevMember, 'target', 1, prevConfig)
assert('previous chord contains the non-chord class', same(prevInputs.previousChord, [2]))
const prevRanked = scoreCandidates(prevInputs, weights)
// 62 vs 64 M2 0; repeat +15; not current chord; previous chord member +8
assert('+8 applies to a non-chord pitch in the previous chord', scoreOf(prevRanked, 62) === 23)

const noPrev = pieceFrom([
  line('target', [note('p', 62, 0, 0.5)]),
  line('other', [note('e', 64, 1, 2)]),
])
const noPrevInputs = scorerInputsAt(noPrev, 'target', 1, prevConfig)
assert('no earlier sounding grid means no previous chord', noPrevInputs.previousChord === null)
const noPrevRanked = scoreCandidates(noPrevInputs, weights)
assert('+8 is absent when there is no previous chord', scoreOf(noPrevRanked, 62) === 15)

// No intentional chordal dissonance exception: a chord tone still takes the dissonant penalty.
const dissonantChord = pieceFrom([
  line('target', [note('p', 71, 0, 0.5)]),
  line('other', [note('f', 65, 0, 3)]),
])
const dissonantInputs = scorerInputsAt(dissonantChord, 'target', 1, {
  ...defaults,
  override: [5, 11],
  lineRanges: { target: { min: 71, max: 71 } },
})
const dissonantRanked = scoreCandidates(dissonantInputs, weights)
// 71 B vs 65 F: tritone -20; repeat +15; chord +50; previous chord [5] no membership
assert('chord tone still receives the dissonant penalty', scoreOf(dissonantRanked, 71) === 45)

const fourthFixture = scorerInputsAt(
  pieceFrom([
    line('target', [note('p', 69, 0, 0.5)]),
    line('other', [note('o', 64, 0, 3)]),
  ]),
  'target',
  1,
  { ...defaults, override: [0, 4, 7], lineRanges: { target: { min: 69, max: 69 } } },
)
assert('perfect fourth uses the later +4 weight', scoreOf(scoreCandidates(fourthFixture, weights), 69) === 4 + 15)

const seventhVertical = scorerInputsAt(
  pieceFrom([
    line('target', [note('p', 71, 0, 0.5)]),
    line('other', [note('o', 60, 0, 3)]),
  ]),
  'target',
  1,
  { ...defaults, override: [0, 4, 7], lineRanges: { target: { min: 71, max: 74 } } },
)
const seventhVerticalRanked = scoreCandidates(seventhVertical, weights)
assert('major seventh is dissonant', scoreOf(seventhVerticalRanked, 71) === -20 + 15)
// 74 vs sounding 60 is a minor seventh (10 semitones). Previous 71, distance 3.
assert('minor seventh vertical weight is 0', scoreOf(seventhVerticalRanked, 74) === 6)

// Parallel fifths: previous 60/67, then other voice 69 and candidate 62. Motion adds 0.
const parallel = pieceFrom([
  line('target', [note('p', 60, 0, 0.5)]),
  line('other', [note('a', 67, 0, 0.5), note('b', 69, 1, 2)]),
])
const parallelInputs = scorerInputsAt(parallel, 'target', 1, {
  ...defaults,
  override: [0, 4, 7],
  lineRanges: { target: { min: 62, max: 62 } },
})
assert('parallel fixture other previous pitch', parallelInputs.previousPitchesByLine.other === 67)
assert('parallel fixture previous target', parallelInputs.previousTargetPitch === 60)
const parallelRanked = scoreCandidates(parallelInputs, weights)
// 62 vs 69: perfect fifth? |62-69|=7, yes P5 +12; distance from 60 is 2 +15; not chord; previous chord [7] no
assert('parallel fifths add no penalty and no bonus', scoreOf(parallelRanked, 62) === 27)

// Weight 0 turns a factor off.
const chordOff = scoreCandidates(rankedInputs, withWeights(defaults, { chordTone: 0 }).weights)
assert('chord tone weight 0 removes the +50', scoreOf(chordOff, 60) === 27)
const prevOff = scoreCandidates(prevInputs, withWeights(defaults, { previousChordResolution: 0 }).weights)
assert('previous-chord weight 0 removes the +8', scoreOf(prevOff, 62) === 15)
const unisonOff = scoreCandidates(rankedInputs, withWeights(defaults, { unison: 0 }).weights)
assert('unison weight 0 removes the unison points', scoreOf(unisonOff, 64) === 73)

// Best score <= 0 yields no good notes.
const negativeOnly = pieceFrom([
  line('target', []),
  line('other', [note('o', 60, 0, 2)]),
])
const negativeInputs = scorerInputsAt(negativeOnly, 'target', 0, {
  ...defaults,
  lineRanges: { target: { min: 61, max: 61 } },
})
const negativeRanked = scoreCandidates(negativeInputs, weights)
assert('best score can be at most 0', negativeRanked[0].score <= 0)
assert('best score <= 0 yields no good notes', same(goodNotes(negativeRanked), []))

// Top 6 cap when more than 6 pitches meet 70 percent of best.
const wide = scoreCandidates(
  scorerInputsAt(rankedFixture, 'target', 1, {
    ...rankedConfig,
    lineRanges: { target: { min: 48, max: 72 } },
  }),
  withWeights(defaults, {
    chordTone: 50,
    goodVertical: 0,
    dissonantVertical: 0,
    unison: 0,
    perfectFourth: 0,
    melodicStep: 0,
    melodicThirdFourth: 0,
    largerLeap: 0,
    previousChordResolution: 0,
  }).weights,
)
const wideGood = goodNotes(wide)
assert('wide chord-tone ranking still starts with the best score', wide[0].score === 50)
assert('good notes cap at top 6', wideGood.length === 6)
assert('capped good notes stay in ranked order', same(pitchesOf(wideGood), pitchesOf(wide).slice(0, 6)))

// Each Mode A position is scored on its own inputs.
const modeAConfig = { ...defaults, highlightMode: 'allChords' }
const modeA = predictionInputs(demo, 't1', modeAConfig)
const modeAScores = scoreInputPositions(modeA.inputs, weights)
assert('mode A scores every considered position', modeAScores.length === modeA.inputs.length)
assert('mode A has more than one position', modeA.inputs.length > 1)
const posTwo = modeA.inputs.findIndex((entry) => entry.evaluationBeat === 2)
const posTwoQuarter = modeA.inputs.findIndex((entry) => entry.evaluationBeat === 2.25)
assert('mode A position 2 exists', posTwo >= 0)
assert('mode A position 2.25 exists', posTwoQuarter >= 0)
assert(
  'mode A position 2 matches scoring that position alone',
  same(modeAScores[posTwo], scoreCandidates(modeA.inputs[posTwo], weights)),
)
assert(
  'mode A position 2.25 matches scoring that position alone',
  same(modeAScores[posTwoQuarter], scoreCandidates(modeA.inputs[posTwoQuarter], weights)),
)
assert(
  'mode A positions with different inputs are not forced to the same ranking',
  !same(modeA.inputs[posTwo].previousChord, modeA.inputs[posTwoQuarter].previousChord),
)

const demoModeB = predictionInputs(demo, 't1', defaults)
const demoRanked = scoreCandidates(demoModeB.inputs[0], weights)
assert('demo mode B ranks the default 48-72 range', demoRanked.length === 25)
assert('demo ranking stays inside 48-72', demoRanked.every((entry) => entry.pitch >= 48 && entry.pitch <= 72))
assert(
  'demo ranking is sorted by score then lower MIDI',
  demoRanked.every((entry, index) => {
    if (index === 0) return true
    const prev = demoRanked[index - 1]
    return prev.score > entry.score || (prev.score === entry.score && prev.pitch < entry.pitch)
  }),
)

// Same-start leftover stays in the input builder: first note in note order wins.
const sameStart = pieceFrom([
  line('target', [note('first', 60, 0, 0.5), note('second', 67, 0, 0.5), note('later', 64, 2, 1)]),
  line('other', [note('o', 64, 0, 3)]),
])
assert('same start keeps the first previous note', previousPitchOnLine(sameStart.tracks[0], 1) === 60)
const sameStartInputs = scorerInputsAt(sameStart, 'target', 1, {
  ...defaults,
  lineRanges: { target: { min: 60, max: 60 } },
})
assert('scorer reads the kept previous pitch', sameStartInputs.previousTargetPitch === 60)
const sameStartRanked = scoreCandidates(sameStartInputs, weights)
// previous 60, candidate 60: repeat +15; sounding 64 M3 +12; inferred chord [4] is one class, no override, no chord bonus
assert('same-start previous pitch is the one scored', scoreOf(sameStartRanked, 60) === 27)

const frozen = JSON.stringify(demo)
const before = clonePiece(demo)
scoreCandidates(scorerInputsAt(before, 't1', 7, defaults), weights)
scoreInputPositions(predictionInputs(before, 't1', modeAConfig).inputs, weights)
assert('scoring does not change the piece', JSON.stringify(before) === frozen)

if (failed > 0) {
  console.error(`${failed} failed, ${passed} passed`)
  process.exit(1)
}
console.log(`${passed} passed`)
