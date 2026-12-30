import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

process.env.B2_DATA_DIR = mkdtempSync(join(tmpdir(), 'b2-generation-'))
process.env.OPENAI_API_KEY = 'sk-test'
process.env.OPENAI_SYNTHESIS_MODEL = 'test'
process.env.B2_PARALLEL_PARTS = '3'
const { createRun, getRun, startAttempt, claimPlay, retryRun, reuseRun } = await import('../lib/runs')
const { makeUnit } = await import('../lib/ai')
const { deleteExam } = await import('../lib/delete-exam')
const { saveMedia, insertTurn } = await import('../lib/media')
const { one, getUsage, setBudget, paid, reserve, settle, retryTemporary, run } = await import('../lib/db')
setBudget(100)

type Input = { theme: string; part: number; focus: string; topics: string[]; revision?: { issue?: string; previous?: unknown }; questions?: Record<string, unknown>[] }
function mockAI(t: TestContext, reply: (name: string, input: Input) => unknown) {
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    const result = await reply(body.text.format.name, JSON.parse(body.input))
    if (result instanceof Response) return result
    return Response.json({ object: 'response', output: [
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(result) }] },
    ], usage: { input_tokens: 300, output_tokens: 300 } })
  })
}

async function until(condition: () => boolean) {
  for (let i = 0; i < 250; i++) {
    if (condition()) return
    await wait(20)
  }
  assert.fail('Timed out waiting for generation')
}

const essay = { instructions: 'Write an essay', writing: [{ id: 'a', genre: 'Essay', title: 'Libraries', prompt: 'Discuss.', points: ['cost', 'access', 'your idea'] }] }

test('parallel Writing tasks get separate topics and a correction keeps the same assignments', async t => {
  const assignments: string[][] = []
  mockAI(t, (_, { topics, part, revision }) => {
    assignments.push(topics)
    if (part === 2 && !revision?.issue) return { ...essay, writing: [] }
    return { ...essay, writing: topics.map((prompt, index) => ({ ...essay.writing[0], id: String(index), prompt })) }
  })
  const paper = createRun({ mode: 'paper', paper: 'writing' }, 'ai')
  await until(() => getRun(paper.id).run.units.every(unit => unit.state === 'ready'))
  assert.equal(assignments.length, 3)
  const choices = assignments.filter(a => a.length === 3)
  assert.deepEqual(choices[0], choices[1])
  assert.equal(new Set(assignments.flat()).size, 4)
})

test('three concurrent jobs across runs, individual retry while peers are busy and no duplicate work', async t => {
  const calls: string[] = []
  const hold = Promise.withResolvers<void>()
  let active = 0, peak = 0
  mockAI(t, async (_, { focus }) => {
    calls.push(focus)
    peak = Math.max(peak, ++active)
    try {
      if (focus === 'retry' && calls.filter(name => name === focus).length <= 3) return { ...essay, writing: [] }
      if (focus.startsWith('hold')) await hold.promise
      return essay
    } finally { active-- }
  })
  const ids = ['retry','hold1','hold2','hold3','last'].map(focus => createRun({ mode: 'exercise', paper: 'writing', part: 1, focus }, 'ai').id)
  const state = (i: number) => getRun(ids[i]).run.units[0].state
  try {
    await until(() => state(0) === 'error' && active === 3)
    assert.equal(state(4), 'queued')
    retryRun(ids[0], 'writing', 1)
    assert.throws(() => retryRun(ids[0], 'writing', 1))
    assert.equal(state(0), 'queued')
  } finally { hold.resolve() }
  await until(() => ids.every((_, i) => state(i) === 'ready'))
  assert.equal(peak, 3)
  assert.equal(calls.filter(name => name === 'retry').length, 4)
  assert.equal(calls.length, 8)
  assert.throws(() => retryRun(ids[0], 'writing', 1))
})

const item = { prompt: '', stem: '', clip: '', answers: ['A'], partial: [], evidence: 'supported here', explanation: '', distractors: '', skill: '', drill: '', cue: '' }
const audit = (first: number, answers: string[]) => ({ fitsLevel: true, reason: '', reviews: answers.map((answer, i) => ({ number: first + i, answer, ambiguous: false, evidence: 'reason' })) })

test('repairs a flagged transformation with the prior draft, preserving blind review', async t => {
  let checks = 0
  let revision: Input['revision']
  let blind = true
  mockAI(t, (name, data) => {
    if (name === 'b2_blind_review') {
      blind &&= data.questions!.every(q => !('answers' in q))
      const first = checks++ === 0
      return audit(25, Array.from({ length: 6 }, (_, index) => index === 1 && first ? 'different answer' : 'as much as'))
    }
    revision = data.revision
    return { instructions: 'Fill gaps', clips: [], passages: [], questions: Array.from({ length: 6 }, (_, i) =>
      ({ ...item, prompt: 'First.\nSecond {{' + (25 + i) + '}} sentence.', options: [], answers: ['as much as'], partial: ['as much', 'as'], stem: 'MUCH', evidence: '' })) }
  })
  const unit = await makeUnit('reading', 4)
  assert.equal(checks, 2)
  assert.ok(blind)
  assert.ok(revision?.previous)
  assert.match(revision?.issue ?? '', /Question 26/)
  assert.match(unit.questions[0].key.evidence, /as much as/)
})

test('matching uses a single set of choices and retries temporary rate limits', async t => {
  let requests = 0
  mockAI(t, name => {
    if (!requests++) return Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429 })
    if (name === 'b2_blind_review') return audit(37, [...'ABCDEF'])
    return { instructions: 'Match', clips: [], passages: [{ label: '', text: 'word '.repeat(400) + '{{37}} {{38}} {{39}} {{40}} {{41}} {{42}}' }],
      sharedOptions: [...'ABCDEFG'].map(id => ({ id, text: 'Sentence ' + id })),
      questions: [...'ABCDEF'].map(id => ({ ...item, answers: [id] })) }
  })
  const unit = await makeUnit('reading', 6)
  assert.equal(requests, 3)
  assert.equal(unit.questions.length, 6)
  assert.ok(unit.questions.every(q => q.options === unit.questions[0].options && q.options.length === 7))
})

test('Listening rejects repeated audio before review and keeps questions paired to their topics', async t => {
  const topics = ['trains', 'gardens', 'sailing', 'friends', 'pets', 'cinema', 'dancing', 'photography']
  let reviewTopics: string[] = []
  let correction = ''
  mockAI(t, (name, data) => {
    if (name === 'b2_blind_review') {
      reviewTopics = data.topics
      // Option order is shuffled before review, so solve by the option text, not a fixed letter.
      return audit(1, data.questions!.map(q => (q.options as { id: string; text: string }[]).find(option => option.text === 'Choice A')!.id))
    }
    correction = data.revision?.issue ?? ''
    return { instructions: 'Listen', passages: [],
      clips: data.topics.map((topic, i) => ({ id: 'clip' + i, lines: [{ voice: 0, text: ('I really enjoy ' + (correction ? topic : 'trains') + ' ').repeat(16) }] })),
      questions: data.topics.map((topic, i) => ({ ...item, clip: 'clip' + i, cue: 'I really enjoy', prompt: 'What does the speaker say about ' + topic + '?',
        options: [...'ABC'].map(id => ({ id, text: 'Choice ' + id })) })) }
  })
  const unit = await makeUnit('listening', 1, '', '', undefined, topics)
  assert.match(correction, /recording script was reused/)
  assert.deepEqual(reviewTopics, topics)
  for (const [i, question] of unit.questions.entries()) {
    assert.ok(question.prompt.includes(topics[i]))
    assert.equal(question.clip, unit.clips[i].id)
    assert.ok(unit.clips[i].lines[0].text.includes(topics[i]))
  }
})

test('Listening can restore a single numbered gap and a verbatim cue from evidence', async t => {
  mockAI(t, name => name === 'b2_blind_review' ? audit(9, Array(10).fill('market')) : {
    instructions: 'Complete', passages: [], clips: [{ id: 'single', lines: [{ voice: 0, text: 'local market '.repeat(220) }] }],
    questions: Array.from({ length: 10 }, (_, index) => ({ ...item, options: [], answers: ['market'], cue: 'not present',
      evidence: 'local market', prompt: 'A new {{' + (9 + index) + '}}.' })) })
  const unit = await makeUnit('listening', 2)
  assert.ok(unit.questions.every(q => q.prompt === 'A new ______.' && q.clip === 'single' && q.key.cue === 'local market'))
})

test('deleting a full exam cleans linked attempts, media and plays, preserving independent exams and costs', async () => {
  const exam = createRun({ mode: 'exam' }, 'demo')
  const other = createRun({ mode: 'exam' }, 'demo')
  const copy = reuseRun(exam.id)
  const practice = reuseRun(copy.id, { mode: 'exercise', paper: 'listening', part: 2 })
  const listening = startAttempt(practice.id, 'listening', false)
  claimPlay(listening.id, 2, 9)
  const speaking = startAttempt(copy.id, 'speaking', true)
  const media = await saveMedia(Buffer.from('sample'), 'audio/wav', 1, [], speaking.id)
  insertTurn(speaking.id, { id: 'turn', role: 'candidate', part: 1, at: 1, text: 'test', media })
  const file = join(process.env.B2_DATA_DIR!, 'media', media.url.split('/').at(-1)!)
  assert.ok(existsSync(file))
  await paid('test', .01, async () => ({ value: true, eur: .01 }))
  const before = getUsage()
  await assert.rejects(deleteExam(copy.id))
  await deleteExam(exam.id)
  for (const id of [exam.id, copy.id, practice.id]) assert.throws(() => getRun(id))
  assert.equal(getRun(other.id).run.units.length, 17)
  assert.equal(one('SELECT 1 FROM listening_plays WHERE attempt_id = ?', listening.id), undefined)
  assert.equal(existsSync(file), false)
  assert.deepEqual(getUsage(), before)
})

test('deletion cancels queued work and prevents a late response from starting another request', async t => {
  const hold = Promise.withResolvers<void>()
  let calls = 0
  mockAI(t, async () => { calls++; await hold.promise; return {} })
  const exam = createRun({ mode: 'exam' }, 'ai')
  await until(() => calls === 3)
  await deleteExam(exam.id)
  hold.resolve()
  await until(() => getUsage().reserved === 0)
  assert.equal(calls, 3)
  assert.equal(one('SELECT 1 FROM units WHERE run_id = ?', exam.id), undefined)
})

test('retrying within a paper leaves other failures and ready parts untouched', async t => {
  const calls: number[] = []
  const hold = Promise.withResolvers<void>()
  let allowRepair = false
  mockAI(t, async (_, { part }) => {
    calls.push(part)
    if (part === 2) await hold.promise
    if (part === 1 && allowRepair) return essay
    return { ...essay, writing: [] }
  })
  const paper = createRun({ mode: 'paper', paper: 'writing' }, 'ai')
  const states = () => getRun(paper.id).run.units.map(unit => unit.state)
  try {
    await until(() => states()[0] === 'error')
    assert.deepEqual(states(), ['error', 'generating'])
    allowRepair = true
    retryRun(paper.id, 'writing', 1)
    await until(() => states()[0] === 'ready')
    assert.equal(calls.filter(n => n === 2).length, 1)
  } finally { hold.resolve() }
  await until(() => states()[1] === 'error')
  assert.deepEqual(states(), ['ready', 'error'])
  assert.throws(() => retryRun(paper.id, 'writing', 1))
})

test('Speaking discussion waits for the collaborative topic and picks it up after a retry', async t => {
  const themes: string[] = []
  let allowRepair = false
  mockAI(t, (_, { part, theme }) => {
    if (part === 4) themes.push(theme)
    return { instructions: 'Discuss', question: part === 4 ? 'Why do people meet?' : 'Where could we meet?', photos: [], followUp: '', questions: part === 4 ? ['How often?', 'Who with?', 'What for?'] : [],
      ideas: allowRepair ? ['a cafe', 'a park', 'the beach', 'the library', 'the market'] : [], theme: '', decision: 'Choose one.' }
  })
  const paper = createRun({ mode: 'paper', paper: 'speaking' }, 'demo')
  run("UPDATE runs SET source = 'ai' WHERE id = ?", paper.id)
  run("UPDATE units SET state = 'queued', content = NULL WHERE run_id = ? AND part >= 3", paper.id)
  const states = () => getRun(paper.id).run.units.map(unit => unit.state)
  await until(() => states()[2] === 'error')
  assert.equal(states()[3], 'queued')
  assert.deepEqual(themes, [])
  allowRepair = true
  retryRun(paper.id, 'speaking', 3)
  await until(() => states()[3] === 'ready')
  assert.deepEqual(themes, ['Where could we meet?'])
})

test('temporary holds pause concurrent requests, while a genuine budget failure stops immediately', async () => {
  const used = getUsage().used
  setBudget(used + 0.21)
  const id = reserve('in flight', 0.15)
  const next = retryTemporary(() => paid('next', 0.10, async () => ({ value: 'ready', eur: 0.02 })))
  assert.equal(getUsage().reserved, 0.15)
  settle(id, 0.04)
  assert.equal(await next, 'ready')
  await assert.rejects(retryTemporary(() => paid('over limit', 1, async () => ({ value: false }))), /budget/)
  setBudget(100)
})
