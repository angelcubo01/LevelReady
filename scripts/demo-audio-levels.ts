import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { demoMediaPath, isLevel, levelOf, type Level } from '../lib/levels'
import { phasesFor, promptMediaIndex } from '../lib/speaking-levels'
import { joinSpeech } from '../lib/wave'

// Renders every bundled recording of the B1 or C1 demo with the local voices:
// the Listening scripts, the examiner's questions and the scripted partner.
// Usage: npm run demo:audio:levels -- b1|c1
// Keep the destination absolute: loading the voice engine changes the working directory.
const root = process.cwd()
const requested = process.argv[2]
const levels: Level[] = isLevel(requested) && requested !== 'b2' ? [requested] : ['b1', 'c1']

type Script = { id: string; lines: { voice: number; text: string }[] }

async function main() {
  const engine = '../tools/voices/engine.mjs'
  const { render } = await import(engine)
  for (const level of levels) {
    const demo = await import('../lib/demo/' + level + '/index.ts') as {
      demoUnits: { paper: string; part: number; clips: Script[]; speaking?: Parameters<typeof promptMediaIndex>[0] & { question: string; followUp: string; decision: string; questions: string[] } }[]
      demoExchanges: Record<string, string[]>
    }
    const destination = resolve(root, 'public', 'demo', level)
    mkdirSync(destination, { recursive: true })
    const speaking = demo.demoUnits.filter(unit => unit.paper === 'speaking')
    const instructions: Script[] = speaking.flatMap(unit => {
      const task = unit.speaking!
      return [task.question, task.followUp, task.decision, ...task.questions].filter(Boolean).map((text, index) => ({
        id: 'speaking-' + unit.part + '-' + index, lines: [{ voice: 0, text }],
      }))
    })
    const partner: Script[] = Object.entries(demo.demoExchanges).flatMap(([phase, replies]) =>
      replies.map((text, index) => ({ id: 'partner-' + phase + '-' + index, lines: [{ voice: 1, text }] })))
    const clips = demo.demoUnits.filter(unit => unit.paper === 'listening').flatMap(unit => unit.clips)
    const known = new Set(phasesFor(level, speaking as never).map(phase => phase.id))
    for (const id of Object.keys(demo.demoExchanges)) if (!known.has(id)) throw new Error('Unknown partner phase ' + id + ' for ' + level)

    const manifest: Record<string, { url: string; duration: number; segments: number[] }> = {}
    for (const item of [...instructions, ...partner, ...clips]) {
      const lines: Buffer[] = []
      for (const line of item.lines) {
        // Five-speaker recordings use their own voice for each speaker.
        const voice = /^(?:walking|speaker)-\d$/.test(item.id) ? Number(item.id.slice(-1)) - 1 : line.voice
        // Each level has its own delivery speed and pause between speakers.
        lines.push(await render(line.text, voice, levelOf(level).speech.pace))
      }
      const audio = joinSpeech(lines, 24000, levelOf(level).speech.gap)
      console.log(level, item.id, audio.duration.toFixed(1))
      writeFileSync(join(destination, item.id + '.wav'), audio.file)
      manifest[item.id] = { url: demoMediaPath(level, item.id + '.wav'), duration: audio.duration, segments: audio.segments }
    }
    writeFileSync(join(root, 'lib', 'demo', level, 'audio.json'), JSON.stringify(manifest, null, 2) + '\n')
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
