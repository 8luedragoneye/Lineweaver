/** Monophonic pitch for a sung line. YIN, on a downsampled copy of the mic buffer. */

const MIN_HZ = 55
const MAX_HZ = 1100
const YIN_THRESHOLD = 0.15

export type PitchReading = { hz: number; clarity: number }

export function rootMeanSquare(samples: Float32Array): number {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440)
}

/** Null when the buffer is quiet, unvoiced, or outside a sung range. */
export function readPitch(samples: Float32Array, sampleRate: number): PitchReading | null {
  if (samples.length < 256 || sampleRate <= 0) return null
  if (rootMeanSquare(samples) < 0.008) return null

  let data = samples
  let rate = sampleRate
  while (rate > 16000 && data.length >= 512) {
    const next = new Float32Array(Math.floor(data.length / 2))
    for (let i = 0; i < next.length; i++) next[i] = (data[i * 2] + data[i * 2 + 1]) * 0.5
    data = next
    rate *= 0.5
  }

  const half = Math.floor(data.length / 2)
  const minTau = Math.max(2, Math.floor(rate / MAX_HZ))
  const maxTau = Math.min(half - 2, Math.floor(rate / MIN_HZ))
  if (maxTau <= minTau) return null

  const diff = new Float32Array(maxTau + 1)
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0
    for (let i = 0; i < half; i++) {
      const delta = data[i] - data[i + tau]
      sum += delta * delta
    }
    diff[tau] = sum
  }

  const cmnd = new Float32Array(maxTau + 1)
  cmnd[0] = 1
  let running = 0
  for (let tau = 1; tau <= maxTau; tau++) {
    running += diff[tau]
    cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1
  }

  let tau = minTau
  while (tau <= maxTau && cmnd[tau] > YIN_THRESHOLD) tau++
  if (tau > maxTau) return null
  while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) tau++

  const prev = cmnd[tau - 1]
  const next = cmnd[tau + 1]
  const denom = prev + next - 2 * cmnd[tau]
  const shift = denom === 0 ? 0 : (prev - next) / (2 * denom)
  const period = tau + shift
  if (period <= 0) return null

  const hz = rate / period
  if (hz < MIN_HZ || hz > MAX_HZ) return null
  return { hz, clarity: 1 - cmnd[tau] }
}
