import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { APP_NAME } from '../lib/brand'
import { cueStart, introSpeechEnd, questionStart } from '../lib/listening'
import { introPath, LEVEL_IDS, levelOf } from '../lib/levels'
import { trimSpeech, wave } from '../lib/wave'

// One opening per level and part: soft music, the product name and the part,
// exactly two seconds of silence, then a short cue tone. The timings are the
// constants in lib/listening.ts, so the player splices the recording on the
// next sample without a gap.
const rate = 24000
const samples = (seconds: number) => Math.round(seconds * rate)
const level = (id: string) => ({ b1: 'B one', b2: 'B two', c1: 'C one' })[id]!
const part = ['one', 'two', 'three', 'four']
const voiceStart = 0.4
const voicePeak = 17000

// A warm C major sixth chord with a slow swell. It stays far under the voice.
function music(length: number) {
  const out = new Float64Array(length)
  const notes = [[261.63, 1], [329.63, 0.8], [392, 0.7], [440, 0.45]]
  for (let i = 0; i < length; i++) {
    const t = i / rate
    let value = 0
    for (const [frequency, weight] of notes) value += Math.sin(2 * Math.PI * frequency * t + weight) * weight
    const swell = 0.75 + 0.25 * Math.sin(2 * Math.PI * 0.45 * t)
    const fadeIn = Math.min(1, t / 0.28)
    const fadeOut = Math.min(1, Math.max(0, (introSpeechEnd - t) / 0.45))
    out[i] = value * 330 * swell * fadeIn * fadeOut
  }
  return out
}

function build(speech: Buffer) {
  const total = samples(questionStart)
  const end = samples(introSpeechEnd)
  const mix = new Float64Array(total)
  mix.set(music(end))
  const voice = trimSpeech(speech, rate)
  let peak = 1
  for (let i = 0; i < voice.length; i += 2) peak = Math.max(peak, Math.abs(voice.readInt16LE(i)))
  const gain = voicePeak / peak
  const offset = samples(voiceStart)
  if (offset + voice.length / 2 > end) throw new Error('The spoken introduction is too long for the opening.')
  // Voice fades out so it can never end on a click before the silence.
  for (let i = 0; i < voice.length / 2; i++) {
    const tail = Math.min(1, (voice.length / 2 - i) / samples(0.05))
    mix[offset + i] += voice.readInt16LE(i * 2) * gain * tail
  }
  // The cue: a soft 258 Hz tone with a sine-shaped envelope that ends on zero.
  const cue = samples(cueStart)
  const cueLength = total - cue
  for (let i = 0; i < cueLength; i++) {
    const envelope = Math.sin(Math.PI * i / (cueLength - 1))
    mix[cue + i] += Math.sin(2 * Math.PI * 258 * i / rate) * 2000 * envelope
  }
  const pcm = Buffer.alloc(total * 2)
  for (let i = 0; i < total; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(mix[i]))), i * 2)
  // Exactly silent between the end of the speech and the cue.
  pcm.fill(0, end * 2, cue * 2)
  pcm.writeInt16LE(0, pcm.length - 2)
  return wave(pcm, rate)
}

// The voice engine changes the working directory when it loads, so resolve the
// destination first.
const destination = resolve(process.cwd(), 'public')

async function generate() {
  const engine = '../tools/voices/engine.mjs'
  const { render } = await import(engine)
  for (const id of LEVEL_IDS) {
    mkdirSync(join(destination, 'demo', id), { recursive: true })
    for (const number of levelOf(id).papers.listening.parts.map(item => item.part)) {
      // Name, level and part. Spelled out so the neural voice reads them cleanly.
      const script = APP_NAME.replace(/([a-z])([A-Z])/g, '$1 $2') + '. ' + level(id) + '. Part ' + part[number - 1] + '.'
      const file = build(await render(script, 0))
      writeFileSync(join(destination, introPath(id, number).slice(1)), file)
      console.log(introPath(id, number), '·', script)
    }
  }
}
generate().catch(error => { console.error(error.message); process.exitCode = 1 })
