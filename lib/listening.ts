import type { Media, PublicUnit } from './exam'
import { DEFAULT_LEVEL, introPath, type Level } from './levels'

export type CueMedia = Media & { segments?: number[] }
export const playKey = (part: number, clip: string) => part + ':' + clip
export function trackFor(unit: PublicUnit, number: number) {
  const question = unit.questions.find(item => item.number === number)
  return unit.clips.find(clip => clip.id === question?.clip)
}

// Every LevelReady listening clip is mono PCM16 at 24 kHz. The four mastered
// openings end with exactly two seconds of silence and a 240 ms cue.
export const introSpeechEnd = 3.05
export const cueStart = introSpeechEnd + 2
export const questionStart = cueStart + .24
const bytesPerSecond = 24000 * 2
const wavHeader = 44

async function loadWav(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Could not load this recording.')
  const file = await response.blob()
  const header = new DataView(await file.slice(0, wavHeader).arrayBuffer())
  if (header.byteLength !== wavHeader || header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645 ||
      header.getUint16(20, true) !== 1 || header.getUint16(22, true) !== 1 || header.getUint32(24, true) !== 24000 ||
      header.getUint16(34, true) !== 16 || header.getUint32(36) !== 0x64617461 || file.size <= wavHeader) {
    throw new Error('Unsupported listening recording.')
  }
  return { header, pcm: file.slice(wavHeader) }
}

// Splice samples before playback. No second decoder, play gesture or network
// request is needed between the end of the cue and the first spoken word.
export async function openingTrack(part: number, src: string | null, signal: AbortSignal, level: Level = DEFAULT_LEVEL) {
  const [{ header, pcm }, recording] = await Promise.all([
    loadWav(introPath(level, part), signal),
    src ? loadWav(src, signal) : null,
  ])
  if (pcm.size !== Math.round(questionStart * bytesPerSecond)) throw new Error('The introduction is incomplete.')
  const samples = recording ? [pcm, recording.pcm] : [pcm.slice(0, Math.round(introSpeechEnd * bytesPerSecond))]
  const size = samples.reduce((sum, sample) => sum + sample.size, 0)
  header.setUint32(4, size + 36, true)
  header.setUint32(40, size, true)
  return new Blob([header, ...samples], { type: 'audio/wav' })
}
