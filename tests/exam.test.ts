import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { currentDemoPath } from '../lib/levels'
import { test } from 'node:test'
import { COUNTS, overallScore, scoreScale, submitGraceMs, taskKey, type Skill } from '../lib/exam'
import { gradeObjective, mark, redact, scoresFor } from '../lib/marking'
import { trackFor } from '../lib/listening'
import { readWave } from '../lib/wave'
import { demoUnits } from '../lib/demo'
import { readFileSync } from 'node:fs'
import { speakingPhases } from '../lib/speaking'

process.env.B2_DATA_DIR = mkdtempSync(join(tmpdir(), 'b2-ledger-test-'))

test('demo covers all parts, conceals answers and awards full marks', () => {
  assert.equal(demoUnits.length, 17)
  for (const paper of ['reading', 'listening'] as const) {
    const units = demoUnits.filter(unit => unit.paper === paper)
    assert.deepEqual(units.map(unit => unit.questions.length), COUNTS[paper])
    const parts = units.map(unit => {
      const answers = Object.fromEntries(unit.questions.map(question => [taskKey(paper, unit.part, question.id), question.key.answers[0]]))
      assert.equal(JSON.stringify(redact(unit)).includes('"key":'), false)
      assert.equal(JSON.stringify(redact(unit)).includes('"lines":'), false)
      const report = gradeObjective(unit, answers)
      assert.equal(report.points, report.max, 'Part ' + unit.part + ' of ' + paper)
      assert.ok(report.exercise)
      return report
    })
    assert.deepEqual(scoresFor(units, parts).map(entry => entry.raw), paper === 'reading' ? [42, 28] : [30])
  }
})

test('cloze passages match the evidence after inserting answers', () => {
  for (const unit of demoUnits.filter(unit => unit.paper === 'reading' && unit.part <= 3)) {
    const text = unit.passages[0].text.replace(/\{\{(\d+)\}\}/g, (_match, number) => {
      const item = unit.questions.find(question => question.number === Number(number))!
      const answer = item.key.answers[0]
      return item.options.find(option => option.id === answer)?.text ?? answer
    }).toLowerCase()
    for (const item of unit.questions) assert.ok(text.includes(item.key.evidence.toLowerCase()), item.key.evidence)
  }
})

test('transformations support partial marks and word limits', () => {
  const part = demoUnits.find(unit => unit.paper === 'reading' && unit.part === 4)!
  assert.equal(mark(part, part.questions[0], 'Haven’t seen Sam since'), 2)
  assert.equal(mark(part, part.questions[0], 'Sam since'), 1)
  assert.equal(mark(part, part.questions[0], 'have really not seen Sam since'), 0)
  assert.equal(mark(part, part.questions[0], 'nothing fits here'), 0)
  assert.equal(mark(part, part.questions[2], 'don’t have to book'), 2)
})

test('scale conversion covers all five skills', () => {
  const anchors: [Skill, number][] = [['Reading', 24], ['Use of English', 18], ['Writing', 24], ['Listening', 18], ['Speaking', 36]]
  const scores = anchors.map(([skill, raw]) => scoreScale(skill, raw))
  assert.deepEqual(scores.map(score => score.scale), [160, 160, 160, 160, 160])
  assert.deepEqual(overallScore(scores), { overall: 160, grade: 'Grade C · B2' })
  assert.equal(overallScore(scores.slice(1)).overall, null)
  assert.equal(scoreScale('Speaking', 13).scale, null)
})

test('all Listening questions point to playable recordings', () => {
  const units = demoUnits.filter(unit => unit.paper === 'listening').map(redact)
  for (const unit of units) {
    for (const item of unit.questions) assert.ok(trackFor(unit, item.number)?.media)
    for (const clip of unit.clips) {
      const local = join('public', currentDemoPath(clip.media!.url).slice(1))
      assert.ok(statSync(local).size > 100)
      assert.ok(readWave(readFileSync(local)).sampleRate > 0)
    }
  }
})

test('play limits follow shared clips and are isolated by attempt', async () => {
  const { claimPlay, createRun, getAttempt, reuseRun, startAttempt } = await import('../lib/runs')
  const exam = createRun({ mode: 'exam' }, 'demo')
  const { id } = startAttempt(exam.id, 'listening', true)
  assert.throws(() => claimPlay(id, 1, 9))
  assert.equal(claimPlay(id, 2, 9).plays, 1)
  assert.equal(claimPlay(id, 2, 17).plays, 2)
  assert.throws(() => claimPlay(id, 2, 18), /Both plays/)
  assert.equal(claimPlay(id, 1, 1).plays, 1)
  assert.equal(claimPlay(id, 1, 2).plays, 1)
  assert.equal(getAttempt(id).plays['2:library'], 2)
  const copy = reuseRun(exam.id)
  assert.equal(copy.materialId, exam.id)
  const retry = startAttempt(copy.id, 'listening', true)
  assert.equal(claimPlay(retry.id, 2, 9).plays, 1)
  assert.throws(() => claimPlay(startAttempt(exam.id, 'reading', true).id, 1, 1))
})

test('Speaking covers the four parts, both pairs of photos and timed discussion', () => {
  const speaking = demoUnits.filter(unit => unit.paper === 'speaking').map(redact)
  const phases = speakingPhases(speaking)
  assert.equal(new Set(phases.map(phase => phase.part)).size, 4)
  assert.ok(existsSync(join('public', currentDemoPath('/demo/speaking-photos.webp'))))
  assert.equal(speaking[1].speaking?.visuals.length, 4)
  assert.deepEqual(phases.filter(phase => phase.part === 3).map(phase => phase.seconds), [15, 120, 60])
})

test('reserving and settling charges updates the available budget', async () => {
  const { getUsage, reserve, setBudget, settle } = await import('../lib/db')
  setBudget(0.20)
  const first = reserve('test', 0.13)
  assert.throws(() => reserve('test', 0.08), /budget/)
  settle(first, 0.04)
  assert.equal(getUsage().used, 0.04)
  assert.equal(getUsage().reserved, 0)
})

test('expired attempts use the last saved draft', async () => {
  const { run } = await import('../lib/db')
  const { createRun, getAttempt, saveAttempt, startAttempt } = await import('../lib/runs')
  const exam = createRun({ mode: 'exam' }, 'demo')
  const attempt = startAttempt(exam.id, 'reading', true)
  const key = taskKey('reading', 1, 'q1')
  assert.equal(attempt.endsAt! - attempt.startedAt, 75 * 60_000)
  saveAttempt(attempt.id, { [key]: 'B' }, [])
  run('UPDATE attempts SET ends_at = ? WHERE id = ?', Date.now() - submitGraceMs - 1, attempt.id)
  assert.equal(getAttempt(attempt.id).state, 'grading')
  await new Promise(resolve => setImmediate(resolve))
  const submitted = getAttempt(attempt.id)
  assert.equal(submitted.state, 'graded')
  assert.equal(submitted.report?.parts[0]?.outcomes?.[0]?.earned, 1)
  assert.throws(() => saveAttempt(attempt.id, { [key]: 'A' }, []), /submitted/)
})

test('answers sent just after the clock reaches zero are kept, later ones are not', async () => {
  const { run } = await import('../lib/db')
  const { createRun, getAttempt, saveAttempt, startAttempt, submitAttempt } = await import('../lib/runs')
  const key = taskKey('reading', 1, 'q1')
  // Within the grace period: the browser's auto-submit carries the last answer.
  const late = startAttempt(createRun({ mode: 'exam' }, 'demo').id, 'reading', true)
  saveAttempt(late.id, { [key]: 'A' }, [])
  run('UPDATE attempts SET ends_at = ? WHERE id = ?', Date.now() - 2_000, late.id)
  assert.equal(getAttempt(late.id).state, 'active')
  submitAttempt(late.id, { [key]: 'B' }, [])
  assert.equal(getAttempt(late.id).answers[key], 'B')
  // After the grace period the server closes the attempt with the last saved draft.
  const closed = startAttempt(createRun({ mode: 'exam' }, 'demo').id, 'reading', true)
  saveAttempt(closed.id, { [key]: 'A' }, [])
  run('UPDATE attempts SET ends_at = ? WHERE id = ?', Date.now() - submitGraceMs - 1, closed.id)
  submitAttempt(closed.id, { [key]: 'B' }, [])
  assert.equal(getAttempt(closed.id).answers[key], 'A')
})

test('free marking resumes by itself after a restart left an attempt waiting', async () => {
  const { run } = await import('../lib/db')
  const { createRun, getAttempt, startAttempt, submitAttempt } = await import('../lib/runs')
  const attempt = startAttempt(createRun({ mode: 'exam' }, 'demo').id, 'reading', true)
  submitAttempt(attempt.id, {}, [])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(getAttempt(attempt.id).state, 'graded')
  // A restart returns interrupted marking to "submitted" and drops the in-memory job.
  run("UPDATE attempts SET state = 'submitted', report = NULL WHERE id = ?", attempt.id)
  assert.equal(getAttempt(attempt.id).state, 'grading')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(getAttempt(attempt.id).state, 'graded')
})

test('objective marking checks each item on its own, ignores trailing punctuation and requires the key word', () => {
  const transform = demoUnits.find(unit => unit.paper === 'reading' && unit.part === 4)!
  // "SINCE" is the key word of the first transformation. A matching segment without it earns nothing.
  assert.equal(mark(transform, transform.questions[0], 'have not seen Sam'), 0)
  assert.equal(mark(transform, transform.questions[0], 'Haven’t seen Sam since.'), 2)
  for (const [paper, part] of [['reading', 6], ['listening', 3]] as const) {
    const unit = demoUnits.find(item => item.paper === paper && item.part === part)!
    const [first, second] = unit.questions
    const right = second.key.answers[0]
    const answers = { [taskKey(paper, part, first.id)]: right, [taskKey(paper, part, second.id)]: right }
    const outcome = gradeObjective(unit, answers).outcomes!
    assert.equal(outcome[1].earned, outcome[1].max, paper + ' part ' + part + ': a correct answer keeps its mark when the letter was used earlier')
  }
  const gaps = demoUnits.find(unit => unit.paper === 'listening' && unit.part === 2)!
  const gap = gaps.questions[0]
  assert.equal(mark(gaps, gap, gap.key.answers[0] + '.'), 1)
  assert.equal(mark(gaps, gap, ' ' + gap.key.answers[0].toUpperCase() + ' ,'), 1)
})

test('a saved API key survives a fresh server process and stays protected on Windows', async () => {
  const { execFileSync } = await import('node:child_process')
  const { setApiKey, hasSavedKey } = await import('../lib/credentials')
  const folder = process.env.B2_DATA_DIR!
  const fake = 'sk-' + crypto.randomUUID()
  assert.throws(() => setApiKey('invalid'))
  try {
    setApiKey(fake)
    assert.equal(hasSavedKey(), true)
    if (process.platform === 'win32') {
      assert.ok(!readFileSync(join(folder, 'api-key.dpapi'), 'utf8').includes(fake))
    }
    const script = "import {apiKey} from './lib/credentials.ts'; if (apiKey() !== process.env.FAKE_KEY) process.exit(1)"
    execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      env: { ...process.env, OPENAI_API_KEY: '', FAKE_KEY: fake }, windowsHide: true,
    })
  } finally { setApiKey(null) }
  assert.equal(hasSavedKey(), false)
})

test('elapsed time stops at submission or the time limit', async () => {
  const { elapsedSeconds } = await import('../lib/exam')
  assert.equal(elapsedSeconds(1000, null, null, 24500), 23)
  assert.equal(elapsedSeconds(1000, 10000, new Date(5000).toISOString()), 4)
  assert.equal(elapsedSeconds(1000, 10000, new Date(15000).toISOString()), 9)
})

test('model sync uses pagination and public specs, filters by task and applies new rates', async () => {
  const { setApiKey } = await import('../lib/credentials')
  const { chooseModels, refreshCatalogue, selectedModels, catalogue } = await import('../lib/models')
  const { textCost, realtimeCost } = await import('../lib/ai')
  const { usdToEur } = await import('../lib/db')
  const { estimate } = await import('../lib/runs')
  const before = estimate({ mode: 'exam' })
  const key = 'sk-' + crypto.randomUUID()
  const urls: string[] = []
  const fake: typeof fetch = async (target, options) => {
    const url = new URL(String(target))
    urls.push(url.href)
    const headers = new Headers(options?.headers)
    if (url.hostname === 'api.openai.com') {
      assert.equal(url.pathname, '/v1/models')
      assert.equal(headers.get('authorization'), 'Bearer ' + key)
      if (!url.searchParams.has('after')) return Response.json({
        data: [{ id: 'gpt-test-future' }, { id: 'gpt-6-luna' }, { id: 'gpt-unsupported' }, { id: 'ft:private' }], last_id: 'gpt-unsupported', has_more: true,
      })
      return Response.json({ data: [{ id: 'gpt-image-2.6-flare' }, { id: 'gpt-transcribe' }, { id: 'gpt-realtime-2.1-mini' }, { id: 'gpt-6.3-astra' }] })
    }
    assert.equal(url.hostname, 'developers.openai.com')
    assert.equal(headers.has('authorization'), false)
    if (!url.href.includes('gpt-test-future')) return new Response('', { status: 404 })
    return new Response(['Model ID: gpt-test-future', '- Input modalities: text, image', '- Output modalities: text',
      '| Responses | v1/responses | Supported |', '- structured_outputs', '### Text tokens',
      '| Input | $2 | 1M tokens |', '| Output | $8 | 1M tokens |'].join('\n'))
  }
  setApiKey(key)
  try {
    const { cards, added: firstAdded } = await refreshCatalogue(fake)
    assert.ok(urls.some(url => url.includes('?after=gpt-unsupported')))
    assert.equal(cards.length, 6)
    assert.deepEqual(firstAdded, [], 'the first refresh does not report every model as new')
    // A model that appears later is reported once, and keeps its price.
    const later: typeof fetch = async (target, options) => {
      const url = new URL(String(target))
      if (url.hostname === 'api.openai.com') {
        const page = await (await fake(target, options)).json() as { data: { id: string }[] }
        return Response.json({ ...page, data: [...page.data, { id: 'gpt-test-newest' }] })
      }
      if (!url.href.includes('gpt-test-newest')) return fake(target, options)
      return new Response(['Model ID: gpt-test-newest', '- Input modalities: text', '- Output modalities: text',
        '| Responses | v1/responses | Supported |', '- structured_outputs', '### Text tokens',
        '| Input | $3 | 1M tokens |', '| Output | $12 | 1M tokens |'].join('\n'))
    }
    const second = await refreshCatalogue(later)
    assert.deepEqual(second.added, ['gpt-test-newest'])
    assert.deepEqual(second.cards.find(card => card.id === 'gpt-test-newest')?.text, { input: 3, output: 12 })
    assert.equal((await refreshCatalogue(later)).added.length, 0, 'a model is only reported as new once')
    await refreshCatalogue(fake)
    assert.deepEqual(cards.filter(c => c.jobs.includes('images')).map(c => c.id), ['gpt-image-2.6-flare'])
    assert.deepEqual(cards.filter(c => c.jobs.includes('audioReview')).map(c => c.id), ['gpt-6.3-astra'])
    assert.throws(() => chooseModels({ text: 'gpt-transcribe' }))
    assert.throws(() => chooseModels({ images: 'gpt-image-2.6-sunburst' }))
    chooseModels({ text: 'gpt-test-future' })
    assert.equal(selectedModels().text, 'gpt-test-future')
    assert.equal(textCost(selectedModels().text, {input_tokens:1e6,output_tokens:1e6}), usdToEur(10))
    assert.ok(estimate({ mode: 'exam' }) > before)
    assert.equal(realtimeCost({output_tokens_details:{audio_tokens:1e6}},'gpt-realtime-2.1-mini'), usdToEur(20))
    await assert.rejects(refreshCatalogue(async () => new Response('', { status: 401 })), /API key/)
    assert.equal(catalogue().cards.length, 6)
    chooseModels({ text: 'gpt-6-luna' })
    setApiKey('sk-' + crypto.randomUUID())
    assert.equal(catalogue().refreshed, null)
  } finally { setApiKey(null) }
})

test('exam numbers are stable across retakes, unrelated practice and deletion', async () => {
  const { createRun, getRun, startAttempt, reuseRun } = await import('../lib/runs')
  const { deleteExam } = await import('../lib/delete-exam')
  const first = createRun({ mode: 'exam' }, 'demo')
  assert.ok(Number.isInteger(first.materialNumber))
  const secondTry = reuseRun(first.id)
  assert.equal(secondTry.materialNumber, first.materialNumber)
  assert.equal(startAttempt(secondTry.id, 'listening', true).examReference, String(first.materialNumber))
  createRun({ mode: 'exercise', paper: 'reading', part: 1 }, 'demo')
  const second = createRun({ mode: 'exam' }, 'demo')
  assert.equal(second.materialNumber, first.materialNumber + 1)
  await deleteExam(second.id)
  const third = createRun({ mode: 'exam' }, 'demo')
  assert.equal(third.materialNumber, first.materialNumber + 2)
  assert.equal(getRun(first.id).run.materialNumber, first.materialNumber)
})

test('legacy material gets chronological numbers, with separate sequences and no duplicate assignment', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { assignMaterialNumbers } = await import('../lib/db')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`
      CREATE TABLE runs (id TEXT PRIMARY KEY, created_at TEXT, scope TEXT);
      CREATE TABLE material_links (run_id TEXT PRIMARY KEY, original_id TEXT);
      CREATE TABLE material_numbers (series TEXT, number INTEGER, run_id TEXT UNIQUE, PRIMARY KEY(series, number));
      INSERT INTO runs VALUES ('latest', '2026-03-01', '{"mode":"exam"}'),
        ('early', '2026-01-01', '{"mode":"exam"}'), ('practice', '2026-01-02', '{"mode":"paper"}'),
        ('copy', '2026-01-03', '{"mode":"exam"}'), ('middle', '2026-02-01', '{"mode":"exam"}');
      INSERT INTO material_links VALUES ('copy','early');
    `)
    assignMaterialNumbers(db)
    assignMaterialNumbers(db)
    const numbers = db.prepare('SELECT run_id, number FROM material_numbers').all()
    assert.deepEqual(Object.fromEntries(numbers.map(item => [item.run_id, item.number])), { early: 1, middle: 2, latest: 3, practice: 1 })
  } finally { db.close() }
})

test('solutions print ready parts despite unrelated failures and never invent open-task keys', async () => {
  const { createRun } = await import('../lib/runs')
  const { printable } = await import('../lib/print')
  const { run } = await import('../lib/db')
  const exam = createRun({ mode: 'exam' }, 'demo')
  run("UPDATE units SET state = 'error', content = NULL WHERE run_id = ? AND (paper = 'speaking' OR (paper = 'reading' AND part = 6))", exam.id)
  const solutions = await printable(exam.id, 'solutions').text()
  assert.match(solutions, /12 of 17 parts ready/)
  assert.match(solutions, /a real <strong class="solution">sense<\/strong> of what/)
  assert.match(solutions, /one week \/ 1 week \/ a week/)
  assert.equal(solutions.match(/class="answer-key"/g)?.length, 2)
  assert.doesNotMatch(solutions, /Finding a quieter way across town/)
  assert.throws(() => printable(exam.id, 'blank'), /Wait for all parts/)
  for (const paper of ['speaking', 'writing'] as const) {
    const practice = createRun({ mode: 'paper', paper }, 'demo')
    assert.throws(() => printable(practice.id, 'solutions'), /Reading or Listening/)
    assert.equal(printable(practice.id, 'blank').status, 200)
  }
})

test('reset preserves untouched work, limits the clock and rejects stale or out-of-part changes', async () => {
  const { createRun, startAttempt, resetExamAttempt, submitAttempt, getAttempt, saveAttempt, getRun, claimPlay } = await import('../lib/runs')
  const { deleteExam } = await import('../lib/delete-exam')
  const exam = createRun({ mode: 'exam' }, 'demo')
  const listening = startAttempt(exam.id, 'listening', true)
  const reading = startAttempt(exam.id, 'reading', true)
  const key = (part: number) => taskKey('listening', part, listening.units[part - 1].questions[0].id)
  const kept = key(1), reset = key(2)
  assert.throws(() => resetExamAttempt(listening.id, 2), /marked paper/)
  claimPlay(listening.id, 1, 1)
  claimPlay(listening.id, 2, 9)
  claimPlay(listening.id, 2, 9)
  submitAttempt(listening.id, { [kept]: 'B', [reset]: 'paper' }, [kept, reset])
  await new Promise(resolve => setImmediate(resolve))
  assert.throws(() => resetExamAttempt(listening.id, 5), /available part/)
  const fresh = resetExamAttempt(listening.id, 2)
  assert.equal(fresh.runId, exam.id)
  assert.equal(fresh.previousId, listening.id)
  assert.deepEqual(fresh.units, [listening.units[1]])
  assert.equal(fresh.endsAt! - fresh.startedAt, 600_000)
  assert.deepEqual(fresh.answers, {})
  assert.deepEqual(fresh.marked, [])
  assert.deepEqual(fresh.plays, {})
  assert.throws(() => resetExamAttempt(listening.id, 2), /marked paper/)
  assert.throws(() => claimPlay(fresh.id, 1, 1), /not being repeated/)
  assert.equal(claimPlay(fresh.id, 2, 9).plays, 1)
  saveAttempt(fresh.id, { [reset]: 'ladder', [kept]: 'A' }, [reset])
  assert.deepEqual(getAttempt(fresh.id).answers, { [reset]: 'ladder' })
  submitAttempt(fresh.id, { [reset]: 'ladder', [kept]: 'C' }, [])
  await new Promise(resolve => setImmediate(resolve))
  const result = getAttempt(fresh.id)
  assert.deepEqual(result.answers, { [kept]: 'B', [reset]: 'ladder' })
  assert.deepEqual(result.marked, [kept])
  assert.equal(result.plays['1:extract-1'], 1)
  assert.equal(result.report?.parts.length, 4)
  assert.equal(result.report?.parts[1].outcomes?.[0].earned, 1)
  assert.equal(getAttempt(listening.id).answers[reset], 'paper')
  assert.equal(getRun(exam.id).run.attempts.find(a => a.paper === 'reading')?.id, reading.id)
  const whole = resetExamAttempt(result.id)
  assert.deepEqual(whole.plays, {})
  assert.deepEqual(whole.answers, {})
  assert.equal(whole.units.length, 4)
  assert.equal(whole.endsAt! - whole.startedAt, 40 * 60_000)
  await deleteExam(exam.id)
  for (const id of [listening.id, fresh.id, whole.id, reading.id]) assert.throws(() => getAttempt(id), /not found/)
})

test('resetting Writing keeps the untouched feedback and Speaking protects shared recordings', async () => {
  const { createRun, startAttempt, resetExamAttempt, submitAttempt, getAttempt } = await import('../lib/runs')
  const { saveMedia, insertTurn, getMedia, readTurns, removeAttemptMedia } = await import('../lib/media')
  const { run } = await import('../lib/db')
  const exam = createRun({ mode: 'exam' }, 'demo')
  const writing = startAttempt(exam.id, 'writing', true)
  const essay = taskKey('writing', 1, writing.units[0].writing[0].id)
  const choice = taskKey('writing', 2, 'selected')
  submitAttempt(writing.id, { [essay]: 'Original essay', [choice]: 'email' }, [])
  await new Promise(resolve => setImmediate(resolve))
  const report = getAttempt(writing.id).report!
  report.parts[0].summary = 'Original feedback'
  run('UPDATE attempts SET report=? WHERE id=?', JSON.stringify(report), writing.id)
  const next = resetExamAttempt(writing.id, 2)
  assert.deepEqual(next.answers, {})
  submitAttempt(next.id, {}, [])
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(getAttempt(next.id).answers, { [essay]: 'Original essay' })
  assert.equal(getAttempt(next.id).report!.parts[0].summary, 'Original feedback')

  const speaking = startAttempt(exam.id, 'speaking', true)
  const media = await saveMedia(Buffer.from('recording'), 'audio/webm', 4, [], speaking.id)
  const mediaId = media.url.split('/').at(-1)!
  insertTurn(speaking.id, { id: 'preserved', role: 'candidate', part: 1, text: 'Hello', at: Date.now(), media })
  insertTurn(speaking.id, { id: 'repeated', role: 'candidate', part: 2, text: 'Here', at: Date.now() })
  submitAttempt(speaking.id)
  await new Promise(resolve => setImmediate(resolve))
  const fresh = resetExamAttempt(speaking.id, 2)
  assert.deepEqual(speakingPhases(fresh.units).map(p => p.part), [2, 2, 2])
  assert.deepEqual(readTurns(fresh.id).map(turn => turn.part), [1])
  await removeAttemptMedia(speaking.id)
  assert.equal((await getMedia(mediaId)).file.toString(), 'recording')
  await removeAttemptMedia(fresh.id)
  await assert.rejects(getMedia(mediaId))
})
