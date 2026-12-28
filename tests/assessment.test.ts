import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { SPEAKING_CRITERIA, WRITING_CRITERIA, taskKey, unitsFor } from '../lib/exam'
import { topicsFor } from '../lib/topics'

process.env.B2_DATA_DIR = mkdtempSync(join(tmpdir(), 'b2-marking-'))
process.env.OPENAI_API_KEY = 'sk-test'
const { createRun, getAttempt, resetExamAttempt, retryGrade, startAttempt, submitAttempt } = await import('../lib/runs')
const { insertTurn, saveMedia } = await import('../lib/media')
const { run } = await import('../lib/db')

async function finished(id: string) {
  for (let i = 0; i < 200; i++) {
    const attempt = getAttempt(id)
    if (attempt.state !== 'grading') return attempt
    await wait(10)
  }
  assert.fail('Timed out waiting for marking')
}

function provider(t: TestContext) {
  const requests: { name: string; input: string; clips: string[]; required: string[] }[] = []
  let transcriptions = 0
  let rejectNext = false
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/transcriptions')) {
      transcriptions++
      return Response.json({ text: 'I prefer outdoor activities.' })
    }
    const body = JSON.parse(String(init.body))
    const { name, schema } = body.text.format
    const content = typeof body.input === 'string' ? [] : body.input[0].content
    requests.push({ name, input: content.at(-1)?.text ?? body.input, required: schema.properties.criteria.required,
      clips: content.slice(0, -1).map((part: { audio_url: string }) => part.audio_url) })
    if (rejectNext) {
      rejectNext = false
      return Response.json({ error: { code: 'invalid_request_error' } }, { status: 400 })
    }
    const speaking = name === 'b2_speaking_feedback'
    const marks = speaking ? [3, 4, 3.5, 3, 4] : [5, 3, 4, 2]
    const criteria = Object.fromEntries((speaking ? SPEAKING_CRITERIA : WRITING_CRITERIA).map((band, i) =>
      [band, { score: marks[i], evidence: 'Example evidence', advice: 'Advice' }]))
    const report = { criteria, summary: 'Personal feedback', priority: 'Priority', strengths: [], exercise: 'Exercise', revision: 'Rewrite',
      ...(speaking ? { partNotes: [{ part: 2, evidence: 'Outdoor activities', strength: 'Reasons', priority: 'Accuracy', exercise: 'Compare' }] } : {}) }
    return Response.json({ object: 'response', output: [
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(report) }] },
    ], usage: { input_tokens: 300, output_tokens: 300 } })
  })
  return { requests, transcriptions: () => transcriptions, rejectOnce: () => { rejectNext = true } }
}

test('a saved demo can be marked on the actual selected answer, bypassing cached sample feedback', async t => {
  const ai = provider(t)
  const exam = createRun({ mode: 'exam' }, 'demo')
  const { id } = startAttempt(exam.id, 'writing', false)
  const essay = taskKey('writing', 1, 'essay')
  submitAttempt(id, { [essay]: 'My original essay.', 'writing-2-selected': 'email', 'writing-2-email': 'Hi Alex!', 'writing-2-article': 'Unused draft' })
  const sample = await finished(id)
  assert.equal(sample.report?.sample, true)
  assert.equal(ai.requests.length, 0)
  submitAttempt(id, { [essay]: 'Replaced after deadline' }, [], true)
  const result = await finished(id)
  assert.equal(result.error, undefined)
  assert.equal(result.report?.sample, false)
  assert.equal(result.report?.attemptedAt, sample.report?.attemptedAt)
  assert.equal(result.report?.skills[0].raw, 28)
  assert.deepEqual(ai.requests.map(req => JSON.parse(req.input).response), ['My original essay.', 'Hi Alex!'])
  assert.equal(JSON.parse(ai.requests[1].input).task.id, 'email')
  assert.deepEqual(ai.requests[0].required, WRITING_CRITERIA)
  const next = resetExamAttempt(id, 1)
  submitAttempt(next.id, { [essay]: 'Second essay' }, [], true)
  assert.equal((await finished(next.id)).report?.skills[0].raw, 28)
  assert.equal(ai.requests.length, 3)
})

test('opt-in Speaking uses candidate audio and persists the transcript across a failed review', async t => {
  const ai = provider(t)
  const { id } = startAttempt(createRun({ mode: 'exam' }, 'demo').id, 'speaking', false)
  const media = await saveMedia(Buffer.from('candidate'), 'audio/webm', 4, [], id)
  insertTurn(id, { id: 'examiner', role: 'examiner', part: 2, at: 1, text: 'Compare the photos.' })
  insertTurn(id, { id: 'response', role: 'candidate', part: 2, at: 2, text: '', media })
  ai.rejectOnce()
  submitAttempt(id, {}, [], true)
  assert.equal((await finished(id)).state, 'submitted')
  retryGrade(id)
  const result = await finished(id)
  assert.equal(result.error, undefined)
  assert.equal(ai.transcriptions(), 1)
  assert.equal(ai.requests.length, 2)
  assert.deepEqual(ai.requests[0].required, SPEAKING_CRITERIA)
  assert.deepEqual(ai.requests[0].clips, ['data:audio/webm;base64,' + Buffer.from('candidate').toString('base64')])
  const { transcript, parts } = JSON.parse(ai.requests[0].input)
  assert.equal(transcript[0].recording, null)
  assert.equal(transcript[1].recording, 1)
  assert.equal(transcript[1].text, 'I prefer outdoor activities.')
  assert.equal(parts[1].photos.length, 4)
  assert.equal(result.report?.parts[2].summary, 'Outdoor activities')
  assert.equal(result.report?.skills[0].raw, 43)
})

test('AI exams mark automatically and never infer pronunciation from text alone', async t => {
  const ai = provider(t)
  const exam = createRun({ mode: 'exam' }, 'demo')
  run("UPDATE runs SET source = 'ai' WHERE id = ?", exam.id)
  const { id } = startAttempt(exam.id, 'speaking', false)
  insertTurn(id, { id: 'text-only', role: 'candidate', part: 1, at: 1, text: 'I like sport.' })
  submitAttempt(id)
  const { report } = await finished(id)
  assert.equal(report?.parts[0].criteria?.find(item => item.name === 'Pronunciation')?.score, null)
  assert.equal(report?.parts[0].points, null)
  assert.deepEqual(report?.skills, [])
  const writing = startAttempt(exam.id, 'writing', false)
  submitAttempt(writing.id, { 'writing-1-essay': 'I like this idea.' })
  assert.deepEqual((await finished(writing.id)).report?.parts.map(p => p.points), [14, 0])
  assert.deepEqual(ai.requests.map(req => req.name), ['b2_speaking_feedback', 'b2_writing_feedback'])
})

test('every independent exercise has its own subject, stable on retries and shuffled per exam', () => {
  const topics = (id: string) => unitsFor({ mode: 'exam' }).flatMap(unit => topicsFor(id, unit.paper, unit.part))
  const all = topics('first')
  assert.equal(new Set(all).size, all.length)
  assert.deepEqual(topics('first'), all)
  assert.notDeepEqual(topics('next'), all)
  assert.equal(topicsFor('first', 'listening', 1).length, 8)
  assert.equal(topicsFor('first', 'listening', 3).length, 1)
  assert.equal(topicsFor('first', 'writing', 2).length, 3)
  assert.equal(topicsFor('first', 'reading', 4).length, 6)
})
