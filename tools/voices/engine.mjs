import { KokoroTTS } from 'kokoro-js'
import { fileURLToPath } from 'node:url'

// Only the voice process changes directory. kokoro-js resolves voice files
// against the working directory on some Windows installations.
process.chdir(fileURLToPath(new URL('./node_modules/kokoro-js/voices/', import.meta.url)))
const engine = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' })
const voices = ['bf_emma', 'bm_george', 'af_heart', 'am_michael', 'bf_isabella']
const speeds = [0.85, 0.97, 0.93, 0.97, 0.92]

// `pace` scales the base rate of the voice. 1 keeps the original B2 delivery.
export async function render(text, index, pace = 1) {
  const voice = voices[index]
  if (!(pace >= 0.6 && pace <= 1.4)) throw new Error('Unsupported speech pace')
  if (!voice || !text.trim()) throw new Error('Empty script or unknown speaker')
  const parts = []
  // Keep each utterance within the model's context even for long monologues.
  const chunks = []
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    for (const word of segment.trim().split(/\s+/)) {
      if (word.length > 255) throw new Error('Word too long for speech')
      if (!chunks.at(-1) || chunks.at(-1).length + word.length > 279) chunks.push(word)
      else chunks[chunks.length - 1] += ' ' + word
    }
    if (chunks.at(-1)?.length > 110) chunks.push('')
  }
  for (const script of chunks.filter(Boolean)) {
    const { audio, sampling_rate } = await engine.generate(script.trim(), { voice, speed: speeds[index] * pace })
    if (!audio.length || sampling_rate !== 24000) throw new Error('Unexpected speech output')
    const pcm = Buffer.alloc(audio.length * 2)
    for (let i = 0; i < audio.length; i++) pcm.writeInt16LE(Math.round(Math.min(1, Math.max(-1, audio[i])) * 32767), i * 2)
    parts.push(pcm)
  }
  return Buffer.concat(parts)
}
