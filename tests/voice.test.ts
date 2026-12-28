import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { currentDemoPath } from '../lib/levels'
import { demoUnits, demoVoice } from '../lib/demo'
import { demoExchanges, demoReply, speakingPhases } from '../lib/speaking'
import { turnDetector } from '../lib/turn-detection'
import { introSpeechEnd, cueStart, questionStart, openingTrack } from '../lib/listening'
import { readWave, trimSpeech } from '../lib/wave'

process.env.B2_DATA_DIR = mkdtempSync(join(tmpdir(), 'b2-voice-test-'))
const phases = speakingPhases(demoUnits.filter(unit => unit.paper === 'speaking'))

test('recorded dialogue ignores a click, waits through short pauses and sends only once', () => {
  const detect = turnDetector()
  assert.equal(detect(.1, 0), false)
  assert.equal(detect(.001, 2200), false)
  for (let i = 0; i < 10; i++) assert.equal(detect(.05, 2500 + i * 70), false)
  assert.equal(detect(.002, 4550), false)
  assert.equal(detect(.1, 4600), false)
  assert.equal(detect(.001, 6400), true)
  assert.equal(detect(.001, 6800), false)
})

test('dialogues have different, playable replies for each question and decision', () => {
  for (const phase of phases.filter(p => p.kind === 'partner' || p.kind === 'dialogue')) {
    const first = demoReply(phase, [])
    const second = demoReply(phase, [first.text])
    if (phase.kind === 'dialogue') assert.notEqual(first.text, second.text)
    for (const [index] of demoExchanges[phase.id].entries()) {
      const file = demoVoice['partner-' + phase.id + '-' + index]
      assert.ok(file.duration > 1)
      assert.equal(readWave(readFileSync(join('public', currentDemoPath(file.url)))).sampleRate, 24000)
    }
  }
})

test('new demo audio durations and cue offsets match the final files', () => {
  for (const media of Object.values(demoVoice)) {
    const { pcm, sampleRate } = readWave(readFileSync(join('public', currentDemoPath(media.url))))
    assert.equal(sampleRate, 24000)
    assert.ok(Math.abs(pcm.length / (2 * sampleRate) - media.duration) < .02)
    assert.equal(media.segments?.[0], 0)
    assert.ok(media.segments?.every((point, i, all) => point < media.duration && (!i || point > all[i - 1])))
  }
})

test('trimming keeps space for the first and last sounds', () => {
  const input = Buffer.alloc(8000)
  input.writeInt16LE(5000, 4000)
  input.writeInt16LE(-4000, 5000)
  const output = trimSpeech(input, 1000)
  assert.equal(output.length, 1002 + 150 + 300)
  assert.equal(output.readInt16LE(150), 5000)
})

test('live partner uses the current topic and recent conversation without leaking other parts', async () => {
  const { liveInstructions } = await import('../lib/voice')
  const decision = phases.find(p => p.id === '3-2')!
  const instructions = liveInstructions(decision, ['Evening groups'], [
    { id: '1', role: 'candidate', part: 2, at: 1, text: 'irrelevant photo comparison' },
    { id: '2', role: 'candidate', part: 3, at: 2, text: 'travel costs' },
  ])
  assert.match(instructions, /travel costs/)
  assert.match(instructions, /Negotiate/)
  assert.doesNotMatch(instructions, /irrelevant photo/)
})

test('local voices are optional and can only be used for synthesis', async () => {
  const { chooseModels, localVoicesInstalled } = await import('../lib/models')
  const { estimate } = await import('../lib/runs')
  assert.throws(() => chooseModels({ realtime: 'kokoro-local' }))
  if (!localVoicesInstalled()) {
    assert.throws(() => chooseModels({ synthesis: 'kokoro-local' }))
    return
  }
  chooseModels({ synthesis: 'gpt-realtime-2.1-mini' })
  const before = estimate({ mode: 'exam' })
  chooseModels({ synthesis: 'kokoro-local' })
  assert.ok(before > estimate({ mode: 'exam' }))
})

test('all four openings have two seconds of silence, a gentle cue and a sample-exact join', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string) => new Response(readFileSync(join('public', currentDemoPath(url)))))
  const units = demoUnits.filter(unit => unit.paper === 'listening')
  for (const { part, clips } of units) {
    const intro = readWave(readFileSync(join('public', currentDemoPath('/intro-' + part + '.wav'))))
    const bytes = (seconds: number) => Math.round(seconds * 48000)
    assert.equal(intro.sampleRate, 24000)
    assert.equal(intro.pcm.length, bytes(questionStart))
    const silence = intro.pcm.subarray(bytes(introSpeechEnd), bytes(cueStart))
    assert.equal(silence.length, 96000)
    assert.ok(silence.every(value => !value))
    const cue = intro.pcm.subarray(bytes(cueStart))
    let max = 0
    for (let i = 0; i < cue.length; i += 2) max = Math.max(max, Math.abs(cue.readInt16LE(i)))
    assert.ok(max > 500 && max < 3000)
    assert.equal(cue.readInt16LE(cue.length - 2), 0)
    const src = clips[0].media!.url
    const signal = new AbortController().signal
    const merged = await openingTrack(part, src, signal)
    const { pcm } = readWave(Buffer.from(await merged.arrayBuffer()))
    assert.ok(pcm.subarray(0, intro.pcm.length).equals(intro.pcm))
    assert.ok(pcm.subarray(intro.pcm.length).equals(readWave(readFileSync(join('public', currentDemoPath(src)))).pcm))
    const exhausted = await openingTrack(part, null, signal)
    assert.equal(exhausted.size, bytes(introSpeechEnd) + 44)
  }
})
