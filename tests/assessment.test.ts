import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { SPEAKING_CRITERIA, WRITING_CRITERIA, taskKey, unitsFor } from '../lib/exam'
import { topicsFor } from '../lib/topics'
import { feedbackInLanguage } from '../lib/feedback-language'

process.env.B2_DATA_DIR = mkdtempSync(join(tmpdir(), 'b2-marking-'))
process.env.OPENAI_API_KEY = 'sk-test'
const { createRun, getAttempt, resetExamAttempt, retryGrade, startAttempt, submitAttempt, translateSavedFeedback } = await import('../lib/runs')
const { insertTurn, saveMedia } = await import('../lib/media')
const { run } = await import('../lib/db')
const { writingAssessment, speakingAssessment } = await import('../lib/ai')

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
  const translations: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/transcriptions')) {
      transcriptions++
      return Response.json({ text: 'I prefer outdoor activities.' })
    }
    const body = JSON.parse(String(init.body))
    const { name, schema } = body.text.format
    const content = typeof body.input === 'string' ? [] : body.input[0].content
    if (name === 'feedback_es_report') {
      // The Spanish copy is a separate, cheap text request made after the grader answered in English.
      translations.push(JSON.parse(body.input))
      const source = JSON.parse(body.input) as { criteria: { name: string }[]; partNotes: unknown[] }
      return Response.json({ object: 'response', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify({
        summary: 'Corrección personalizada', priority: 'Mejora la precisión', strengths: [], exercise: 'Practica con un ejemplo',
        criteria: source.criteria.map(item => ({ name: item.name, evidence: 'La evidencia dice «I like sport.»', advice: 'Desarrolla la idea.' })),
        partNotes: source.partNotes.length ? [{ part: 2, evidence: 'Explicaste tu preferencia.', strength: 'Diste motivos.', priority: 'Precisión', exercise: 'Compara las fotos.' }] : [],
      }) }] }], usage: { input_tokens: 300, output_tokens: 300 } })
    }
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
  return { requests, translations, transcriptions: () => transcriptions, rejectOnce: () => { rejectNext = true } }
}

test('AI feedback can include Spanish without changing the English examples or assessment criteria', async t => {
  const ai = provider(t)
  const task = { id: 'essay', genre: 'Essay', title: 'Topic', prompt: 'What makes a good holiday?', points: [] }
  const written = await writingAssessment(task, 'I like sport.', 'Write an essay in English.', 'b2', true)
  const part = { part: 1, title: 'Essay', points: 14, max: 20, ...written }
  const translated = feedbackInLanguage(part, 'es')
  assert.equal(translated.summary, 'Corrección personalizada')
  assert.equal(translated.criteria?.[0].evidence, 'La evidencia dice «I like sport.»')
  assert.equal(translated.criteria?.[0].score, part.criteria[0].score)
  assert.equal(translated.revision, 'Rewrite')
  assert.equal(feedbackInLanguage(part, 'en').summary, 'Personal feedback')
  assert.equal(JSON.parse(ai.requests[0].input).task.prompt, task.prompt)

  const spoken = await speakingAssessment([], [{ id: 'answer', part: 2, at: 0, text: 'I like sport.', role: 'candidate' }], new Map(), 'b2', true)
  assert.equal(spoken.spanishPartNotes?.[0].evidence, 'Explicaste tu preferencia.')
  assert.equal(spoken.criteria.find(item => item.name === 'Pronunciation')?.score, null)
})

test('translating previously saved AI comments keeps the original scores and questions', async t => {
  const exam = createRun({ mode: 'exercise', paper: 'reading', part: 1 }, 'demo')
  run("UPDATE runs SET source='ai' WHERE id=?", exam.id)
  const { id } = startAttempt(exam.id, 'reading', false)
  submitAttempt(id)
  const original = await finished(id)
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests++
    const body = JSON.parse(String(init.body))
    assert.equal(body.text.format.name, 'feedback_es')
    const { phrases } = JSON.parse(body.input) as { phrases: string[] }
    assert.ok(phrases.includes(original.report!.parts[0].outcomes![0].explanation))
    assert.ok(!phrases.includes(original.units[0].questions[0].prompt))
    return Response.json({ object: 'response', output: [{ type: 'message', role: 'assistant', content: [{
      type: 'output_text', text: JSON.stringify({ translations: phrases.map((_, index) => 'Comentario en español ' + index) }),
    }] }], usage: { input_tokens: 300, output_tokens: 300 } })
  })
  const translated = await translateSavedFeedback(id)
  assert.deepEqual(translated.units, original.units)
  assert.deepEqual(translated.report?.skills, original.report?.skills)
  const correction = feedbackInLanguage(translated.report!.parts[0], 'es').outcomes![0]
  assert.deepEqual(correction.correct, original.report!.parts[0].outcomes![0].correct)
  assert.match(correction.explanation, /^Comentario en español/)
  assert.equal(translated.report!.parts[0].outcomes![0].explanation, original.report!.parts[0].outcomes![0].explanation)
  await translateSavedFeedback(id)
  assert.equal(requests, 1, 'saved translations do not incur a second request')
})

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
