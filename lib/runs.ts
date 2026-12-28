import { examinerAudio } from './examiner'
import { speakingPhases } from './speaking'
import { localModel } from './catalogue'
import { selectedModels, modelCard } from './models'
import { playKey, trackFor } from './listening'
import { randomUUID } from 'node:crypto'
import { all, AppError, assignMaterialNumbers, usdToEur, fromJson, getUsage, now, one, providerFailure, retryTemporary, run, toJson, transaction } from './db'
import { aiUsable, hasKey, generateSpeakingPhoto, makeUnit, speakingAssessment, synthesize, transcribe, writingAssessment } from './ai'
import { dropMedia, getMedia, readTurns } from './media'
import { demoUnitsFor } from './demo/registry'
import { DEFAULT_LEVEL, isLevel, levelOf, type Level } from './levels'
import { elapsedSeconds, PAPERS, SPEAKING_CRITERIA, WRITING_CRITERIA, overallScore, submitGraceMs, taskKey, timings, unitsFor, type Attempt, type Feedback, type Paper, type Report, type Run, type Scope, type Score, type Skill, type Source, type Unit, type UnitStatus } from './exam'
import { gradeObjective, redact, scoresFor } from './marking'
import { topicsFor } from './topics'
import { practiceContext, viewing, withPractice, type PracticeContext } from './multiacademy/practice-context'
import { requireFullExamAllowed } from './multiacademy/limits'
import { completeReview, personName, queueReview, reviewInfo, sendPolicy, sentInfo, teachersOf, teachingEnabled } from './multiacademy/relations'

type RunRow = { id: string; scope: string; source: Source; created_at: string; previous_attempt: string | null; level?: string }
type UnitRow = { paper: Paper; part: number; state: UnitStatus['state']; content: string | null; error: string | null }
export type AttemptRow = { restart_part: number | null; previous_id: string | null; id: string; run_id: string; paper: Paper; state: Attempt['state']; started_at: number; ends_at: number | null; listening_at: number | null; answers: string; marked: string; report: string | null; error: string | null; submitted_at: string | null }
type Task = { id: string; paper: Paper; part: number; context?: PracticeContext }
type GenerationQueue = { pending: Map<string, Task>; active: Map<string, AbortController> }
const jobs = globalThis as typeof globalThis & { b2Queue?: GenerationQueue; b2Grades?: Map<string, Promise<void>> }
const queue: GenerationQueue = jobs.b2Queue ??= { pending: new Map(), active: new Map() }
const parallelParts = 3
const gradingJobs = () => jobs.b2Grades ??= new Map()

export function getRunRow(id: string) {
  const item = one<RunRow>('SELECT * FROM runs WHERE id = ?' + ownRun('runs.id'), id)
  if (!item) throw new AppError(404, 'Exam not found.')
  return item
}
function ownRun(reference: 'runs.id' | 'a.run_id' | 'attempts.run_id') {
  return practiceContext()
    ? ` AND EXISTS (SELECT 1 FROM run_ownership o WHERE o.run_id=${reference} AND o.user_id=practice_user() AND o.academy_id=practice_academy())`
    : ''
}
function getRows(runId: string, paper?: Paper) {
  return paper ? all<UnitRow>('SELECT * FROM units WHERE run_id = ? AND paper = ? ORDER BY part', runId, paper)
    : all<UnitRow>('SELECT * FROM units WHERE run_id = ? ORDER BY rowid', runId)
}
export function readyUnits(runId: string, paper: Paper) {
  const origin = getRunRow(runId)
  const demo = origin.source === 'demo'
  return getRows(runId, paper).filter(row => row.state === 'ready' && row.content).map(row => {
    const unit = fromJson<Unit>(row.content!)
    // Older demo attempts have the same questions but Spanish answer explanations.
    if (demo && unit.questions.length) {
      const current = demoUnitsFor(isLevel(origin.level) ? origin.level : DEFAULT_LEVEL).find(item => item.paper === paper && item.part === unit.part)
      for (const question of unit.questions) {
        const match = current?.questions.find(item => item.id === question.id && item.prompt === question.prompt)
        if (match) {
          const { explanation, distractors, skill, drill } = match.key
          Object.assign(question.key, { explanation, distractors, skill, drill })
        }
      }
    }
    return unit
  })
}
function materialId(id: string) {
  return one<{ original_id: string }>('SELECT original_id FROM material_links WHERE run_id = ?', id)?.original_id ?? id
}
export function materialNumber(id: string) {
  const ref = one<{ number: number }>('SELECT number FROM material_numbers WHERE run_id = ?', materialId(id))
  if (!ref) throw new AppError(404, 'Exam number unavailable.')
  return ref.number
}
function runView(row: RunRow): Run {
  return {
    id: row.id, materialId: materialId(row.id), materialNumber: materialNumber(row.id), source: row.source, scope: fromJson(row.scope), createdAt: row.created_at,
    units: all<UnitStatus>('SELECT paper, part, state, error FROM units WHERE run_id = ? ORDER BY rowid', row.id)
      .map(item => ({ ...item, error: item.error ?? undefined })),
    attempts: all<AttemptRow>(`SELECT a.id, paper, state, started_at, ends_at, submitted_at, r.part AS restart_part, r.previous_id
      FROM attempts a LEFT JOIN exam_restarts r ON a.id=r.attempt_id WHERE run_id = ? ORDER BY started_at`, row.id)
      .map(item => ({ id: item.id, paper: item.paper, state: item.state, restartPart: item.restart_part ?? undefined, previousId: item.previous_id ?? undefined, elapsed: elapsedSeconds(item.started_at, item.ends_at, item.submitted_at) })),
    sent: teachingEnabled() ? sentInfo(row.id) : undefined,
  }
}

export function estimate(scope: Scope) {
  const models = selectedModels()
  const generation = modelCard(models.text)?.text
  const review = modelCard(models.reviewer)?.text
  const speech = models.synthesis === localModel ? 0 : modelCard(models.synthesis)?.audio.output ?? 20
  const image = modelCard(models.images)?.image.output ?? 30
  // Use the reference workload and add the difference for the selected token rates.
  const euros = unitsFor(scope).reduce((sum, { paper, part }) => {
    const objective = paper === 'reading' || paper === 'listening'
    const extraText = 1800 * ((generation?.input ?? .10) - .10) + (objective ? 3500 : 800) * ((generation?.output ?? .50) - .50)
    const extraCheck = objective ? 3500 * ((review?.input ?? 1) - 1) + 1100 * ((review?.output ?? 5) - 5) : 0
    const media = paper === 'listening' ? [.115, .115, .105, .115][part - 1] * speech / 20
      : paper === 'speaking' && part === 2 ? .155 * image / 30 : 0
    return sum + .025 + media + usdToEur((extraText + extraCheck) / 1e6)
  }, 0)
  return Math.ceil(euros * 100 - 1e-8) / 100
}

export function createRun(scope: Scope, source: Source, level: Level = DEFAULT_LEVEL) {
  // A full exam is every paper at once. Accounts limited to single parts may only ask for one paper or part.
  if (scope.mode === 'exam') requireFullExamAllowed()
  if (source === 'ai') {
    if (!hasKey()) throw new AppError(400, 'AI generation is currently unavailable. Contact your platform administrator.', 'credential')
    const { used, reserved, budget } = getUsage()
    if (used + reserved + estimate(scope) > budget + 1e-8) throw new AppError(402, 'This exceeds the remaining budget. Try a single part or contact your platform administrator.', 'budget')
  }
  const id = randomUUID()
  transaction(() => {
    run('INSERT INTO runs (id, source, scope, created_at, level) VALUES (?, ?, ?, ?, ?)', id, source, toJson(scope), now(), level)
    assignMaterialNumbers()
    for (const { paper, part } of unitsFor(scope)) {
      const unit = source === 'demo' ? demoUnitsFor(level).find(item => item.paper === paper && item.part === part) : undefined
      run('INSERT INTO units (run_id, paper, part, state, content) VALUES (?, ?, ?, ?, ?)', id, paper, part, unit ? 'ready' : 'queued', unit ? toJson(unit) : null)
    }
  })
  if (source === 'ai') kickGeneration(id)
  return runView(getRunRow(id))
}

export function getRun(id: string) {
  expireAttempts(id)
  const row = getRunRow(id)
  if (row.source === 'ai' && !viewing() && one("SELECT 1 FROM units WHERE run_id = ? AND state = 'queued'", id)) kickGeneration(id)
  const current = runView(row)
  const reports = all<{ report: string }>("SELECT report FROM attempts WHERE run_id = ? AND state = 'graded' AND report IS NOT NULL", id).map(row => fromJson<Report>(row.report))
  const skills = reports.flatMap(report => report.skills)
  return { run: current, skills, ...overallScore(skills) }
}
export function listRuns() {
  expireAttempts()
  return all<RunRow>('SELECT id,source,scope,created_at FROM runs WHERE 1=1' + ownRun('runs.id') + ' ORDER BY created_at DESC,rowid DESC').map(runView)
}

export function skillProgress() {
  const reports = all<{ report: string }>("SELECT report FROM attempts JOIN runs ON runs.id=attempts.run_id WHERE json_extract(scope,'$.mode')='exam' AND state='graded' AND report IS NOT NULL"
    + ownRun('runs.id') + ' ORDER BY submitted_at DESC LIMIT 100')
  const bySkill = new Map<Skill, Score[]>()
  for (const row of reports) {
    const report = fromJson<Report>(row.report)
    for (const score of report.skills) {
      const scores = bySkill.get(score.skill) ?? []
      if (scores.length < 2) scores.push(score)
      bySkill.set(score.skill, scores)
    }
  }
  return [...bySkill.values()].map(([latest, previous]) => ({ latest, previous: previous ?? null }))
}

export function retryRun(id: string, paper: Paper, part: number) {
  const row = getRunRow(id)
  if (!hasKey() || row.source !== 'ai') throw new AppError(400, 'AI generation is currently unavailable.')
  const changed = run("UPDATE units SET state = 'queued', error = NULL WHERE run_id = ? AND paper = ? AND part = ? AND state = 'error'", id, paper, part)
  if (!changed.changes) throw new AppError(409, 'Only a failed part can be retried.')
  kickGeneration(id, { id, paper, part })
  return runView(row)
}

function writeDraft(id: string, unit: Unit) {
  run('UPDATE units SET content = ? WHERE run_id = ? AND paper = ? AND part = ?', toJson(unit), id, unit.paper, unit.part)
}

async function fillAssets(id: string, unit: Unit, signal: AbortSignal) {
  // A file can finish saving just after its exam was deleted.
  function checkpoint(url: string) {
    if (signal.aborted) {
      void dropMedia(url)
      signal.throwIfAborted()
    }
    writeDraft(id, unit)
  }
  for (const clip of unit.clips) {
    if (!clip.media) {
      signal.throwIfAborted()
      clip.media = await synthesize(clip, undefined, checkpoint)
      const fragments = clip.lines.flatMap(line => line.media ? [line.media.url] : [])
      clip.lines.forEach(line => { delete line.media })
      checkpoint(clip.media.url)
      await Promise.all(fragments.map(dropMedia))
    }
  }
  if (unit.speaking && selectedModels().synthesis === localModel) {
    for (const phase of speakingPhases([unit])) {
      if (selectedModels().synthesis !== localModel) break
      signal.throwIfAborted()
      await examinerAudio(phase.prompt)
    }
  }
  if (unit.speaking?.photos.length) {
    for (const description of unit.speaking.photos.slice(unit.speaking.visuals.length)) {
      signal.throwIfAborted()
      const photo = await generateSpeakingPhoto(description)
      unit.speaking.visuals.push(photo)
      checkpoint(photo.url)
    }
  }
}

function taskKeyForQueue({ id, paper, part }: Task) { return [id, paper, part].join(':') }

function kickGeneration(id: string, priority?: Task) {
  // Build from persisted state so a restart or a retry during another part is safe.
  const rows = all<UnitStatus>('SELECT paper, part, state FROM units WHERE run_id = ? ORDER BY rowid', id)
  const discussion = rows.find(row => row.paper === 'speaking' && row.part === 3)
  for (const { paper, part, state } of rows) {
    if (state !== 'queued') continue
    if (paper === 'speaking' && part === 4 && discussion && discussion.state !== 'ready') continue
    const task = { id, paper, part, context: practiceContext() }
    queue.pending.set(taskKeyForQueue(task), task)
  }
  if (priority && queue.pending.has(taskKeyForQueue(priority))) {
    const key = taskKeyForQueue(priority)
    queue.pending = new Map([[key, queue.pending.get(key)!], ...queue.pending])
  }
  pump()
}

export function cancelGeneration(id: string) {
  for (const [key, task] of queue.pending) if (task.id === id) queue.pending.delete(key)
  for (const [key, controller] of queue.active) if (key.startsWith(id + ':')) controller.abort()
}

function pump() {
  while (queue.active.size < parallelParts && queue.pending.size) {
    const [key, task] = queue.pending.entries().next().value!
    queue.pending.delete(key)
    withPractice(task.context, () => {
      const { id, paper, part } = task
      const row = one<UnitRow>("UPDATE units SET state = 'generating', error = NULL WHERE run_id = ? AND paper = ? AND part = ? AND state = 'queued' RETURNING *", id, paper, part)
      if (!row) return
      const controller = new AbortController()
      queue.active.set(key, controller)
      void generatePart(task, row, controller.signal).catch(error => {
        if (controller.signal.aborted) return
        const problem = providerFailure(error)
        run("UPDATE units SET state = 'error', error = ? WHERE run_id = ? AND paper = ? AND part = ?", problem.message, id, paper, part)
        if (['budget', 'credential', 'quota'].includes(problem.code)) {
          run("UPDATE units SET state = 'error', error = ? WHERE run_id = ? AND state = 'queued'", problem.message, id)
        }
      }).finally(() => {
        queue.active.delete(key)
        if (!controller.signal.aborted && paper === 'speaking' && part === 3) kickGeneration(id)
        else pump()
      })
    })
  }
}

async function generatePart({ id, paper, part }: Task, row: UnitRow, signal: AbortSignal) {
  const scope = fromJson<Scope>(getRunRow(id).scope)
  const theme = paper === 'speaking' && part === 4
    ? readyUnits(id, 'speaking').find(unit => unit.part === 3)?.speaking?.question : undefined
  const topics = theme ? [] : topicsFor(id, paper, part)
  const level = isLevel(getRunRow(id).level) ? getRunRow(id).level as Level : DEFAULT_LEVEL
  const unit = row.content ? fromJson<Unit>(row.content) : await makeUnit(paper, part, scope.focus, theme, signal, topics, level)
  signal.throwIfAborted()
  writeDraft(id, unit)
  await retryTemporary(() => fillAssets(id, unit, signal), signal)
  signal.throwIfAborted()
  run("UPDATE units SET state = 'ready' WHERE run_id = ? AND paper = ? AND part = ?", id, paper, part)
}

export function reuseRun(id: string, scope?: Scope, previousAttempt?: string) {
  const origin = getRunRow(id)
  const newScope = scope ?? fromJson<Scope>(origin.scope)
  // Copying a saved exam would give a full exam too, so it follows the same rule as creating one.
  if (newScope.mode === 'exam') requireFullExamAllowed()
  const target = unitsFor(newScope)
  const existing = getRows(id)
  const selected = target.map(({ paper, part }) => existing.find(item => item.paper === paper && item.part === part && item.state === 'ready' && item.content))
  if (selected.some(item => !item)) throw new AppError(409, 'Some parts of the original exam are not ready yet.')
  const newId = randomUUID()
  transaction(() => {
    run('INSERT INTO runs (id, source, scope, created_at, previous_attempt, level) VALUES (?, ?, ?, ?, ?, ?)', newId, origin.source, toJson(newScope), now(), previousAttempt ?? null, origin.level ?? DEFAULT_LEVEL)
    run('INSERT INTO material_links (run_id, original_id) VALUES (?, ?)', newId, materialId(id))
    for (const item of selected) run("INSERT INTO units (run_id, paper, part, state, content) VALUES (?, ?, ?, 'ready', ?)", newId, item!.paper, item!.part, item!.content)
  })
  return runView(getRunRow(newId))
}

export function startAttempt(runId: string, paper: Paper, timed: boolean) {
  const row = getRunRow(runId)
  const scope = fromJson<Scope>(row.scope)
  const units = getRows(runId, paper)
  if (!units.length || units.some(unit => unit.state !== 'ready')) throw new AppError(409, 'This paper is not ready yet.')
  const existing = one<{ id: string }>('SELECT id FROM attempts WHERE run_id = ? AND paper = ?', runId, paper)
  if (existing) return getAttempt(existing.id)
  let draft: Record<string, string> = {}
  if (row.previous_attempt && paper === 'writing') {
    const previous = getAttemptRow(row.previous_attempt)
    draft = fromJson<Record<string, string>>(previous.answers)
    if (scope.part) draft = Object.fromEntries(Object.entries(draft).filter(([key]) => key.startsWith('writing-' + scope.part + '-')))
  }
  return getAttempt(insertAttempt(runId, paper, timed || scope.mode === 'exam', scope.mode === 'exam', scope.part, draft))
}

function insertAttempt(runId: string, paper: Paper, timed: boolean, exam: boolean, part: number | undefined,
  answers: Record<string, string>, marked: string[] = []) {
  const id = randomUUID()
  const started = Date.now()
  const minutes = part ? timings[paper][part - 1] : PAPERS[paper].minutes
  const ends = timed ? started + minutes * 60_000 : null
  run("INSERT INTO attempts (id, run_id, paper, state, started_at, ends_at, listening_at, answers, marked) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)",
    id, runId, paper, started, ends, paper === 'listening' && exam ? started : null, toJson(answers), toJson(marked))
  if (ends) setTimeout(() => { expireAttempts(runId) }, Math.max(0, ends - Date.now()) + submitGraceMs + 20).unref()
  return id
}

function outsidePart(row: AttemptRow, part: number) {
  const prefix = row.paper + '-' + part + '-'
  return {
    answers: Object.fromEntries(Object.entries(fromJson<Record<string, string>>(row.answers)).filter(([key]) => !key.startsWith(prefix))),
    marked: fromJson<string[]>(row.marked).filter(key => !key.startsWith(prefix)),
  }
}

// Keep the previous feedback as a saved paper. A new ID isolates old tabs,
// speaking progress, listening counters and the marking cache from the retake.
export function resetExamAttempt(id: string, part?: number) {
  return transaction(() => {
    const row = getAttemptRow(id)
    const origin = getRunRow(row.run_id)
    if (row.state !== 'graded' || !row.report || fromJson<Scope>(origin.scope).mode !== 'exam') {
      throw new AppError(409, 'Choose a marked paper in a full exam.')
    }
    const units = getRows(origin.id, row.paper)
    if (units.length !== PAPERS[row.paper].parts.length || units.some(u => u.state !== 'ready' || !u.content) ||
        (part !== undefined && !units.some(u => u.part === part))) {
      throw new AppError(400, 'Choose an available part of this paper.')
    }
    const archive = randomUUID()
    run('INSERT INTO runs (id, source, scope, created_at, level) VALUES (?, ?, ?, ?, ?)', archive, origin.source,
      toJson({ mode: 'paper', paper: row.paper }), row.submitted_at ?? now(), origin.level ?? DEFAULT_LEVEL)
    run('INSERT INTO material_links (run_id, original_id) VALUES (?, ?)', archive, materialId(origin.id))
    run('INSERT INTO units (run_id, paper, part, state, content) SELECT ?, paper, part, state, content FROM units WHERE run_id=? AND paper=?',
      archive, origin.id, row.paper)
    run('UPDATE attempts SET run_id=? WHERE id=?', archive, id)

    const keep = part ? outsidePart(row, part) : { answers: {}, marked: [] }
    const next = insertAttempt(origin.id, row.paper, true, true, part, keep.answers, keep.marked)
    const writing = part && row.paper === 'writing'
      ? fromJson<Report>(row.report).parts.find(item => item.part !== part && item.part > 0) : undefined
    run('INSERT INTO exam_restarts (attempt_id, previous_id, part, writing) VALUES (?,?,?,?)',
      next, id, part ?? null, writing ? toJson(writing) : null)
    if (part && row.paper === 'listening') {
      run('INSERT INTO listening_plays SELECT ?, part, clip, plays FROM listening_plays WHERE attempt_id=? AND part<>?', next, id, part)
    }
    if (part && row.paper === 'speaking') {
      run(`INSERT INTO turns (id, attempt_id, part, role, at, text, media_id, duration)
        SELECT lower(hex(randomblob(16))), ?, part, role, at, text, media_id, duration
        FROM turns WHERE attempt_id=? AND part<>? ORDER BY at, rowid`, next, id, part)
    }
    return getAttempt(next)
  })
}

function expireAttempts(runId?: string) {
  if (viewing()) return
  const active = "SELECT id FROM attempts WHERE state = 'active' AND ends_at + ? <= ?" + ownRun('attempts.run_id')
  const closeBefore = Date.now()
  const rows = runId ? all<{ id: string }>(active + ' AND run_id = ?', submitGraceMs, closeBefore, runId)
    : all<{ id: string }>(active, submitGraceMs, closeBefore)
  for (const { id } of rows) submitAttempt(id)
}

export function getAttemptRow(id: string) {
  const row = one<AttemptRow>('SELECT a.*,r.part AS restart_part,r.previous_id FROM attempts a LEFT JOIN exam_restarts r ON a.id=r.attempt_id WHERE a.id=?'
    + ownRun('a.run_id'), id)
  if (!row) throw new AppError(404, 'Attempt not found.')
  return row
}
export function activeAttempt(id: string, speaking = false) {
  const row = getAttemptRow(id)
  if (row.state !== 'active' || row.ends_at && row.ends_at + submitGraceMs <= Date.now()) {
    if (row.state === 'active') submitAttempt(id)
    throw new AppError(409, 'This attempt has already been submitted.')
  }
  if (speaking && row.paper !== 'speaking') throw new AppError(400, 'This is not a Speaking attempt.')
  return row
}

export function claimPlay(id: string, part: number, question: number) {
  const row = activeAttempt(id)
  if (row.paper !== 'listening') throw new AppError(400, 'This is not a Listening attempt.')
  if (row.restart_part && row.restart_part !== part) throw new AppError(409, 'This part is not being repeated.')
  const unit = readyUnits(row.run_id, row.paper).find(item => item.part === part)
  const clip = unit && trackFor(unit, question)
  if (!clip?.media) throw new AppError(404, 'Recording unavailable.')
  // One atomic statement enforces the limit across tabs and shared questions.
  const result = one<{ plays: number }>(
    'INSERT INTO listening_plays (attempt_id, part, clip, plays) VALUES (?, ?, ?, 1) ON CONFLICT(attempt_id, part, clip) DO UPDATE SET plays = plays + 1 WHERE plays < 2 RETURNING plays',
    id, part, clip.id)
  if (!result) throw new AppError(409, 'Both plays have been used for this recording.', 'limit')
  return result
}

export function getAttempt(id: string): Attempt {
  let row = getAttemptRow(id)
  if (row.state === 'active' && row.ends_at && row.ends_at + submitGraceMs <= Date.now() && !viewing()) return submitAttempt(id)
  // A restart returns interrupted marking to "submitted". Local Reading and Listening marking is free,
  // so resume it here instead of waiting for the student to press Retry. A recorded error stops the loop.
  if (row.state === 'submitted' && !row.error && (row.paper === 'reading' || row.paper === 'listening') && !viewing()) {
    kickGrade(id)
    row = getAttemptRow(id)
  }
  const origin = getRunRow(row.run_id)
  const mode = fromJson<Scope>(origin.scope).mode
  const report: Report | undefined = row.report ? fromJson<Report>(row.report) : undefined
  const selected = row.state === 'active' ? row.restart_part : null
  const visible = (key: string) => !selected || key.startsWith(row.paper + '-' + selected + '-')
  return {
    restartPart: row.restart_part ?? undefined, previousId: row.previous_id ?? undefined,
    id, examReference: String(materialNumber(row.run_id)), runId: row.run_id, source: origin.source, mode, paper: row.paper, state: row.state,
    startedAt: row.started_at, endsAt: row.ends_at, plays: Object.fromEntries(
      all<{ part: number; clip: string; plays: number }>('SELECT part, clip, plays FROM listening_plays WHERE attempt_id = ?', id)
        .filter(play => !selected || play.part === selected).map(row => [playKey(row.part, row.clip), row.plays])),
    answers: Object.fromEntries(Object.entries(fromJson<Record<string, string>>(row.answers)).filter(([key]) => visible(key))),
    marked: fromJson<string[]>(row.marked).filter(visible),
    units: readyUnits(row.run_id, row.paper).filter(unit => !selected || unit.part === selected).map(redact),
    turns: row.paper === 'speaking' && (row.state !== 'active' || mode !== 'exam') ? readTurns(id) : [],
    report, error: row.error ?? undefined,
    previousReport: origin.previous_attempt ? readReport(origin.previous_attempt) : undefined,
    review: teachingEnabled() ? reviewInfo(id) : undefined,
    sendsToTeacher: row.state === 'active' && routesToTeacher(row) || undefined,
  }
}

function readReport(id: string): Report | undefined {
  const row = getAttemptRow(id)
  return row.report ? fromJson<Report>(row.report) : undefined
}

function sanitizeAnswers(row: AttemptRow, incoming: Record<string, string>, marks: string[]) {
  const units = readyUnits(row.run_id, row.paper).filter(u => !row.restart_part || u.part === row.restart_part)
  const keep: ReturnType<typeof outsidePart> = row.restart_part ? outsidePart(row, row.restart_part) : { answers: {}, marked: [] }
  const allowed = new Set(units.flatMap(unit => [
    ...unit.questions.map(question => taskKey(row.paper, unit.part, question.id)),
    ...unit.writing.flatMap(task => [taskKey(row.paper, unit.part, task.id), taskKey(row.paper, unit.part, 'selected')]),
  ]))
  for (const [key, value] of Object.entries(incoming)) {
    if (allowed.has(key)) keep.answers[key] = value.slice(0, row.paper === 'writing' ? 8000 : 160)
  }
  keep.marked.push(...[...new Set(marks)].filter(key => allowed.has(key)))
  return keep
}

export function saveAttempt(id: string, incoming: Record<string, string>, marks: string[]) {
  const row = activeAttempt(id)
  const safe = sanitizeAnswers(row, incoming, marks)
  run("UPDATE attempts SET answers = ?, marked = ? WHERE id = ? AND state = 'active'", toJson(safe.answers), toJson(safe.marked), id)
  return { saved: true }
}

export function submitAttempt(id: string, incoming?: Record<string, string>, marks: string[] = [], aiMarking = false) {
  transaction(() => {
    const row = getAttemptRow(id)
    const upgrade = aiMarking && row.state === 'graded' && row.report && fromJson<Report>(row.report).sample
    if (row.state !== 'active' && !upgrade) return
    // Permission to send demo responses is specific to this attempt. Remember
    // it across interrupted grading, never across retakes or imported exams.
    if (aiMarking && getRunRow(row.run_id).source === 'demo') {
      if (row.paper !== 'writing' && row.paper !== 'speaking') throw new AppError(400, 'This paper is marked locally.')
      if (!aiUsable()) throw new AppError(403, 'AI marking is unavailable for your account or academy.', 'credential')
      run('INSERT OR IGNORE INTO demo_ai_marking (attempt_id) VALUES (?)', id)
    }
    if (upgrade) {
      run("UPDATE attempts SET state = 'submitted', error = NULL WHERE id = ?", id)
      return
    }
    const canAccept = incoming && (!row.ends_at || row.ends_at + submitGraceMs > Date.now())
    const values = canAccept ? sanitizeAnswers(row, incoming, marks) : { answers: fromJson<Record<string, string>>(row.answers), marked: fromJson<string[]>(row.marked) }
    run("UPDATE attempts SET state = 'submitted', answers = ?, marked = ?, submitted_at = ?, error = NULL WHERE id = ?", toJson(values.answers), toJson(values.marked), now(), id)
  })
  kickGrade(id)
  return getAttempt(id)
}

/** A student's Writing or Speaking goes to a teacher when it cannot be marked by AI here and now. */
export function routesToTeacher(row: Pick<AttemptRow, 'paper' | 'run_id' | 'id'>) {
  const context = practiceContext()
  if (!context || context.actorId || !teachingEnabled()) return false
  if (row.paper !== 'writing' && row.paper !== 'speaking') return false
  if (!teachersOf(context.userId).length) return false
  const policy = sendPolicy(row.run_id)
  if (policy === 'teacher') return true
  const wantsAI = getRunRow(row.run_id).source === 'ai' || !!one('SELECT 1 FROM demo_ai_marking WHERE attempt_id = ?', row.id)
  // Free sample feedback stays free. Everything that would need AI waits for a person when AI is off.
  return wantsAI && !aiUsable()
}

/** Student asks a teacher to mark a Writing or Speaking attempt that only has sample feedback. */
export function sendToTeacher(id: string) {
  const row = getAttemptRow(id)
  const context = practiceContext()
  if (!context || context.actorId || !teachingEnabled()) throw new AppError(403, 'Only students can send work to a teacher.')
  if (row.paper !== 'writing' && row.paper !== 'speaking') throw new AppError(400, 'Only Writing and Speaking are marked by a teacher.')
  if (row.state !== 'graded' || !row.report || !fromJson<Report>(row.report).sample) throw new AppError(409, 'Choose a saved sample report.')
  if (!teachersOf(context.userId).length) throw new AppError(409, 'You are not in a group with a teacher yet.')
  transaction(() => queueReview(id, context.academyId, context.userId, row.paper))
  return getAttempt(id)
}

/** The teacher's marking of a student's attempt: by hand, or with AI at the teacher's expense. */
export async function markStudentWork(id: string, input: { mode: 'ai' } | { mode: 'manual'; parts: { part: number; points: number | null; summary: string; strengths?: string[]; priority?: string; exercise?: string; criteria?: { name: string; score: number | null; comment?: string }[] }[] }) {
  const context = practiceContext()
  if (!context?.actorId) throw new AppError(403, 'Only a teacher can mark a student’s work.')
  const row = getAttemptRow(id)
  if (row.paper !== 'writing' && row.paper !== 'speaking') throw new AppError(400, 'Reading and Listening are marked automatically.')
  if (row.state !== 'graded' || !row.report || !one('SELECT 1 FROM teacher_reviews WHERE attempt_id=?', id)) throw new AppError(409, 'This work has not been sent for marking.')
  const sample = fromJson<Report>(row.report)
  const teacher = personName(context.actorId)
  if (input.mode === 'ai') {
    if (!aiUsable()) throw new AppError(403, 'AI is unavailable for your account or academy. Mark by hand instead.', 'credential')
    const real = await buildReport({ ...row, report: null }, true)
    real.reviewer = teacher
    transaction(() => {
      run('UPDATE attempts SET report = ?, error = NULL WHERE id = ?', toJson(real), id)
      completeReview(id, context.userId, context.actorId, row.paper)
    })
    return getAttempt(id)
  }
  const max = row.paper === 'writing' ? 20 : 60
  const names = row.paper === 'writing' ? WRITING_CRITERIA : SPEAKING_CRITERIA
  const units = readyUnits(row.run_id, row.paper)
  const parts: Feedback[] = []
  for (const given of input.parts) {
    const template = sample.parts.find(item => item.part === given.part)
    if (!template) throw new AppError(400, 'Part ' + given.part + ' does not belong to this attempt.')
    const limit = given.part === 0 ? 60 : max
    if (given.points !== null && (given.points < 0 || given.points > limit)) throw new AppError(400, 'Marks for part ' + given.part + ' must be between 0 and ' + limit + '.')
    parts.push({
      ...template, points: given.points, max: template.max || limit, sample: undefined,
      summary: given.summary.slice(0, 1500), strengths: (given.strengths ?? []).map(item => item.slice(0, 400)).slice(0, 6),
      priority: (given.priority ?? template.priority).slice(0, 800), exercise: (given.exercise ?? template.exercise).slice(0, 800),
      criteria: given.criteria?.length ? given.criteria.filter(item => names.includes(item.name)).map(item => ({
        name: item.name, score: item.score === null ? null : Math.max(0, Math.min(5, Math.round(item.score))), evidence: (item.comment ?? '').slice(0, 800), advice: '' })) : template.criteria?.map(item => ({ ...item, score: null, evidence: '' })),
    })
  }
  for (const template of sample.parts) if (!parts.some(item => item.part === template.part)) parts.push({ ...template, sample: undefined })
  parts.sort((a, b) => a.part - b.part)
  const skills = scoresFor(units, parts)
  const report: Report = { ...sample, parts, skills, ...overallScore(skills), sample: undefined, reviewer: teacher }
  transaction(() => {
    run('UPDATE attempts SET report = ?, error = NULL WHERE id = ?', toJson(report), id)
    completeReview(id, context.userId, context.actorId, row.paper)
  })
  return getAttempt(id)
}

export function retryGrade(id: string) {
  const row = getAttemptRow(id)
  if (row.state !== 'submitted') throw new AppError(409, 'Marking is not pending.')
  kickGrade(id)
  return getAttempt(id)
}

function kickGrade(id: string) {
  const row = getAttemptRow(id)
  if (row.state !== 'submitted' || gradingJobs().has(id)) return
  run("UPDATE attempts SET state = 'grading', error = NULL WHERE id = ?", id)
  const work = Promise.resolve().then(async () => {
    const origin = getRunRow(row.run_id)
    // Without AI, a student's Writing and Speaking wait for their teacher instead of failing.
    const toTeacher = routesToTeacher(row)
    const useAI = !toTeacher && (origin.source === 'ai' || !!one('SELECT 1 FROM demo_ai_marking WHERE attempt_id = ?', id))
    const report = await buildReport(row, useAI)
    const context = practiceContext()
    if (context?.actorId && !report.sample) report.reviewer = personName(context.actorId)
    run("UPDATE attempts SET state = 'graded', report = ?, error = NULL WHERE id = ?", toJson(report), id)
    if (context && teachingEnabled()) {
      if (toTeacher) queueReview(id, context.academyId, context.userId, row.paper)
      else if (!report.sample) completeReview(id, context.userId, context.actorId, row.paper)
    }
  }).catch(error => {
    const problem = providerFailure(error)
    run("UPDATE attempts SET state = ?, error = ? WHERE id = ?", row.report ? 'graded' : 'submitted', problem.message, id)
  }).finally(() => gradingJobs().delete(id))
  gradingJobs().set(id, work)
}

const perSpeaking = [
  ['Extend your answers with a reason and a short example.', 'Answer a personal question in 20 seconds. Give your opinion, a reason and an example.'],
  ['Compare both pictures and answer the question they share.', 'Speak for a minute. Give one similarity, one difference and a reasoned answer.'],
  ['Invite your partner to speak and build on their ideas.', 'Try “That might work because… What do you think about…?” Then agree on a decision.'],
  ['Explain your opinions and explore the implications.', 'Give a view and an example, then consider when you might change your mind.'],
]
type FeedbackCache = Record<string, Feedback>
function writeFeedbackCache(id: string, values: FeedbackCache) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'grade:' + id, toJson(values))
}
function feedbackCache(id: string) {
  const record = one<{ value: string }>('SELECT value FROM settings WHERE key = ?', 'grade:' + id)
  return record ? fromJson<FeedbackCache>(record.value) : {}
}

async function buildReport(row: AttemptRow, useAI: boolean): Promise<Report> {
  const units = readyUnits(row.run_id, row.paper)
  const answers = fromJson<Record<string, string>>(row.answers)
  const parts: Feedback[] = []
  const cache = feedbackCache(row.id)
  const turns = row.paper === 'speaking' ? readTurns(row.id) : undefined
  const sample = !useAI && (row.paper === 'writing' || row.paper === 'speaking')

  if (row.paper === 'writing') {
    if (row.restart_part) {
      const retained = one<{ writing: string | null }>('SELECT writing FROM exam_restarts WHERE attempt_id=?', row.id)
      if (retained?.writing) {
        const part = fromJson<Feedback>(retained.writing)
        if (!useAI || !part.sample) cache[String(part.part)] = part
      }
    }
    for (const unit of units) {
      const key = String(unit.part)
      if (cache[key] && !(useAI && cache[key].sample)) { parts.push(cache[key]); continue }
      const selected = answers[taskKey('writing', unit.part, 'selected')]
      const task = unit.writing.find(item => item.id === selected) ?? unit.writing.find(item => answers[taskKey('writing', unit.part, item.id)]?.trim()) ?? unit.writing[0]
      const response = answers[taskKey('writing', unit.part, task.id)]?.trim() ?? ''
      let part: Feedback
      if (sample) {
        part = {
          part: unit.part, title: task.genre, points: 12, max: 20, sample: true, taskId: task.id,
          summary: 'Sample feedback illustrating the marking criteria. This score is fictitious.',
          strengths: ['A clear purpose guides the reader from the start.'],
          priority: 'Develop each point with a reason or a concrete example.',
          exercise: 'Pick one paragraph and add an example showing why your proposal would work.',
          criteria: WRITING_CRITERIA.map(name => ({ name, score: 3, evidence: 'Example of a mid-band response.', advice: 'Read the task again and check the purpose of each paragraph.' })),
        }
      } else if (!response) {
        part = { part: unit.part, title: task.genre, taskId: task.id, points: 0, max: 20, summary: 'You submitted a blank answer.', strengths: [],
          priority: 'Address every point in the task.', exercise: 'Outline three paragraphs with an idea and an example in each.',
          criteria: WRITING_CRITERIA.map(name => ({ name, score: 0, evidence: 'No answer submitted.', advice: '' })) }
      } else {
        const feedback = await writingAssessment(task, response, unit.instructions, isLevel(getRunRow(row.run_id).level) ? getRunRow(row.run_id).level as Level : DEFAULT_LEVEL)
        part = { part: unit.part, title: task.genre, taskId: task.id, points: feedback.criteria.reduce((sum, item) => sum + (item.score ?? 0), 0), max: 20, ...feedback }
      }
      parts.push(part)
      cache[key] = part
      writeFeedbackCache(row.id, cache)
    }
  } else if (row.paper === 'speaking') {
    const candidate = (turns ?? []).filter(turn => turn.role === 'candidate' && (turn.text.trim() || turn.media))
    if (sample || !candidate.length) {
      for (const unit of units) {
        const [priority, exercise] = perSpeaking[unit.part - 1]
        parts.push({ part: unit.part, title: unit.title, points: null, max: 0, summary: sample ? 'Sample advice for this part.' : 'There is no spoken answer to assess.', strengths: [], priority, exercise, sample })
      }
      if (sample) parts.unshift({ part: 0, title: 'Speaking assessment', points: 36, max: 60, sample: true, summary: 'Illustrative score only.', strengths: ['A clear answer includes reasons and examples.'], priority: 'Connect your ideas to what your partner says.', exercise: 'Listen to your recording and mark where you justified an opinion.', criteria: SPEAKING_CRITERIA.map(name => ({ name, score: 3, evidence: 'Sample band only. Your voice has not been assessed.', advice: '' })) })
    } else {
      const audio = new Map<string, string>()
      let audioLength = 0
      for (const turn of candidate) {
        if (!turn.media) continue
        const media = await getMedia(turn.media.url.split('/').at(-1) ?? '').catch(() => undefined)
        if (!media) {
          if (!turn.text.trim()) throw new AppError(422, 'A Speaking recording is missing and has no transcript. Check your saved recordings.')
          continue
        }
        // Demo turns and interrupted uploads may have audio but no transcript.
        // Save each completed transcription so a retry does not pay for it again.
        if (!turn.text.trim()) {
          const extension = media.info.mime === 'audio/mp4' ? 'm4a' : media.info.mime.split('/')[1]
          const file = new File([new Uint8Array(media.file)], 'answer.' + extension, { type: media.info.mime })
          turn.text = await retryTemporary(() => transcribe(file, media.info.duration))
          run('UPDATE turns SET text = ? WHERE id = ? AND attempt_id = ?', turn.text, turn.id, row.id)
        }
        if (audioLength + media.file.length > 23_000_000) continue
        audioLength += media.file.length
        audio.set(turn.id, 'data:' + media.info.mime + ';base64,' + media.file.toString('base64'))
      }
      const level = isLevel(getRunRow(row.run_id).level) ? getRunRow(row.run_id).level as Level : DEFAULT_LEVEL
      const result = await speakingAssessment(units, turns!, audio, level)
      // Each level weights its own criteria and reports its own maximum.
      const weights = levelOf(level).speakingWeights
      const points = result.criteria.some(item => item.score === null) ? null : result.criteria.reduce((sum, item) => sum + (item.score ?? 0) * (weights[item.name] ?? 0), 0)
      parts.push({ part: 0, title: 'Speaking assessment', max: levelOf(level).speakingMax, points, ...result })
      for (const unit of units) {
        const answered = candidate.some(turn => turn.part === unit.part)
        const item = answered ? result.partNotes.find(note => note.part === unit.part) : undefined
        const [priority, exercise] = perSpeaking[unit.part - 1]
        parts.push({ part: unit.part, title: unit.title, points: null, max: 0, summary: item?.evidence || (answered ? 'Review your turns for this part in the transcript.' : 'There is no spoken answer to assess.'), strengths: item?.strength ? [item.strength] : [], priority: item?.priority || priority, exercise: item?.exercise || exercise })
      }
    }
  } else {
    parts.push(...units.map(unit => gradeObjective(unit, answers)))
  }

  const skills = scoresFor(units, parts)
  return { parts, skills, ...overallScore(skills), attemptedAt: row.submitted_at ?? now(), turns, sample }
}

export function reviseWriting(id: string, part: number, timed: boolean) {
  const origin = getAttemptRow(id)
  if (origin.paper !== 'writing' || origin.state !== 'graded' || !readyUnits(origin.run_id, 'writing').some(unit => unit.part === part)) throw new AppError(409, 'This task is not ready for revision yet.')
  const next = reuseRun(origin.run_id, { mode: 'review', paper: 'writing', part }, id)
  return startAttempt(next.id, 'writing', timed)
}
