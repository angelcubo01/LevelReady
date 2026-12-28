import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { listeningDemo, speakingDemo } from '../lib/demo/papers'
import { demoExchanges } from '../lib/speaking'
import { joinSpeech } from '../lib/wave'

const root = process.cwd()
const destination = resolve(root, 'public', 'demo')
const clips = listeningDemo.flatMap(unit => unit.clips)
const instructions = speakingDemo.flatMap(unit => {
  const item = unit.speaking!
  return [item.question, item.followUp, item.decision, ...item.questions].filter(Boolean).map((text, index) => ({
    id: 'speaking-' + unit.part + '-' + index, lines: [{ voice: 0, text }],
  }))
})
const partner = Object.entries(demoExchanges).flatMap(([phase, replies]) => replies.map((text, index) => ({
  id: 'partner-' + phase + '-' + index, lines: [{ voice: 1, text }],
})))

async function generate() {
  const engine = '../tools/voices/engine.mjs'
  const { render } = await import(engine)
  mkdirSync(destination, { recursive: true })
  const manifest: Record<string, { url: string; duration: number; segments: number[] }> = {}
  for (const item of [...instructions, ...partner, ...clips]) {
    const lines: Buffer[] = []
    for (const line of item.lines) {
      const voice = item.id.startsWith('walking-') ? Number(item.id.slice(-1)) - 1 : line.voice
      lines.push(await render(line.text, voice))
    }
    const audio = joinSpeech(lines, 24000)
    console.log(item.id, audio.duration.toFixed(1))
    writeFileSync(join(destination, item.id + '.wav'), audio.file)
    manifest[item.id] = { url: '/demo/' + item.id + '.wav', duration: audio.duration, segments: audio.segments }
  }
  writeFileSync(join(root, 'lib', 'demo', 'audio.json'), JSON.stringify(manifest, null, 2) + '\n')
}
generate().catch(error => { console.error(error.message); process.exitCode = 1 })
