import { createReadStream, createWriteStream, statSync } from 'node:fs'
import { link, mkdir, unlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { all, AppError, assignMaterialNumbers, dataDir, getUsage, one, run, setBudget, transaction } from './db'
import { PAPERS, unitsFor, type Scope } from './exam'
import { localVoicesInstalled, selectedModels } from './models'
import { jobIds, localModel } from './catalogue'
import { apiKey, setApiKey } from './credentials'
import { findDemoClip, isDemoPhoto } from './demo/registry'
import { currentDemoPath } from './levels'
import { encryptFile, decryptFile, passwordType, type ImportOptions } from './transfer-file'

const uuid = z.uuid()
const paper = z.enum(['reading', 'writing', 'listening', 'speaking'])
const part = z.int().min(1).max(7)
const text = z.string()
const nullable = text.nullable()
const ticks = z.int().nonnegative()
const keyType = text.regex(/^sk-[A-Za-z0-9_-]{16,512}$/)
const asset = /^\/api\/assets\/([0-9a-f-]{36})(#t=\d+(?:\.\d+)?)?$/
const browser = z.object({
  theme: z.enum(['light', 'dark']).nullable(),
  speed: z.number().min(.8).max(1.2),
})
const requestType = z.object({
  password: passwordType, target: z.union([uuid, z.literal('all'), z.literal('settings')]),
  paper: paper.optional(), part: part.optional(), settings: z.boolean(), key: z.boolean(),
  browser, phases: z.record(uuid, z.int().min(0).max(50)).default({}),
})
const attemptType = z.object({
  id: uuid, paper, state: z.enum(['active', 'submitted', 'graded', 'grading']),
  started_at: ticks, ends_at: ticks.nullable(), listening_at: ticks.nullable(),
  answers: text, marked: text, report: nullable, error: nullable, submitted_at: nullable,
  restart: z.object({ previous_id: uuid.nullable(), part: part.nullable(), writing: nullable }).optional(),
  phase: z.int().min(0).max(50).optional(),
  plays: z.array(z.object({ part, clip: text, plays: z.int().min(1).max(2) })),
  turns: z.array(z.object({ id: text.max(300), part, role: z.enum(['candidate','partner','examiner']),
    at: ticks, text, media_id: uuid.nullable(), duration: z.number().nonnegative().nullable() })),
})
const runType = z.object({
  id: uuid, original: uuid.nullable(), previous_attempt: uuid.nullable(), created_at: z.iso.datetime(),
  source: z.enum(['ai','demo']),
  scope: z.object({ mode: z.enum(['exam','paper','exercise','review']), paper: paper.optional(), part: part.optional(), focus: text.max(250).optional() }),
  units: z.array(z.object({ paper, part, state: z.enum(['ready','error']), content: nullable, error: nullable })).min(1).max(17),
  attempts: z.array(attemptType).max(4),
})
const mediaType = z.object({
  id: uuid, mime: z.enum(['image/webp','image/jpeg','image/png','audio/wav','audio/webm','audio/ogg','audio/mp4','audio/mpeg']),
  owner: uuid.nullable(), duration: z.number().nonnegative(), segments: z.array(z.number().nonnegative()), size: z.int().positive(),
})
const settingsType = browser.extend({
  budget: z.number().min(0).max(1000),
  models: z.record(z.enum(jobIds), text.regex(/^[a-zA-Z0-9_.:-]{1,100}$/)),
  usage: z.array(z.object({ id: uuid, month: text.regex(/^\d{4}-\d{2}$/), kind: text.max(200), amount: ticks,
    state: z.enum(['metered','estimated']), created_at: z.iso.datetime() })),
})
const manifestType = z.object({
  runs: z.array(runType), media: z.array(mediaType),
  voices: z.record(text.regex(/^voice:[a-f0-9]{64}$/), uuid),
  settings: settingsType.optional(), key: keyType.optional(),
})
type Item = z.infer<typeof runType>
type MediaRow = z.infer<typeof mediaType>
type Manifest = z.infer<typeof manifestType>
const invalid = () => new AppError(400, 'This backup contains incomplete or invalid records.')
const urlFor = (id: string) => '/api/assets/' + id

// Only known B2Ready tables and media types travel between installations.
// Never copy a SQLite file, environment file, live call, or machine-specific credential store.
function snapshot(input: z.infer<typeof requestType>) {
  const paths = new Map<string, string>()
  const files = new Map<string, MediaRow>()
  const demo = new Map<string, string>()
  function add(id: string) {
    if (files.has(id)) return
    const row = one<Omit<MediaRow, 'segments'> & { segments: string }>('SELECT * FROM media WHERE id = ?', uuid.parse(id))
    if (!row) throw invalid()
    paths.set(id, resolve(dataDir, 'media', id))
    files.set(id, { ...row, segments: JSON.parse(row.segments) })
  }
  function include(_key: string, value: unknown) {
    if (_key !== 'url' || typeof value !== 'string') return value
    const match = asset.exec(value)
    if (match) { add(match[1]); return value }
    // Bundled recordings and photos sit in /demo/<level>/. Exams saved earlier
    // store the old flat B2 paths, which still resolve to the same files.
    const matchDemo = /^(\/demo\/(?:(?:b1|b2|c1)\/)?[a-z0-9-]+\.(?:wav|webp))(#t=\d+(?:\.\d+)?)?$/.exec(value)
    if (!matchDemo) throw invalid()
    const [, demoPath, fragment = ''] = matchDemo
    const clip = findDemoClip(demoPath)
    if (!clip && !isDemoPhoto(demoPath)) throw invalid()
    if (!demo.has(demoPath)) {
      const id = randomUUID()
      demo.set(demoPath, id)
      paths.set(id, join('public', currentDemoPath(demoPath)))
      files.set(id, { id, owner: null, duration: clip?.duration ?? 0, segments: clip?.segments ?? [],
        size: 0, mime: clip ? 'audio/wav' : 'image/webp' })
    }
    return urlFor(demo.get(demoPath)!) + fragment
  }
  const embedded = (content: string | null) => content === null ? null : JSON.stringify(JSON.parse(content), include)
  const rows = input.target === 'settings' ? [] : all<Omit<Item,'scope'> & { scope: string }>(
    'SELECT r.*, m.original_id AS original FROM runs r LEFT JOIN material_links m ON r.id=m.run_id WHERE ? = \'all\' OR r.id = ? ORDER BY r.rowid',
    input.target, input.target)
  if (input.target === 'settings' && !input.settings && !input.key) throw invalid()
  if (input.target !== 'settings' && input.target !== 'all' && !rows.length) throw new AppError(404, 'Exam not found.')
  const runs: Item[] = rows.map(row => {
    const subset = input.paper && input.target !== 'all'
    const scope: Scope = subset ? { mode: input.part ? 'exercise' : 'paper', paper: input.paper, part: input.part } : JSON.parse(row.scope)
    const units = all<Item['units'][number]>('SELECT paper,part,state,content,error FROM units WHERE run_id=? ORDER BY rowid', row.id)
      .filter(unit => !subset || unit.paper === input.paper && (!input.part || unit.part === input.part))
    if (units.length !== unitsFor(scope).length) throw invalid()
    for (const unit of units) {
      if (!['ready','error'].includes(unit.state)) throw new AppError(409, 'Wait for generation to finish before exporting this material.')
      unit.content = embedded(unit.content)
    }
    const attempts = subset ? [] : all<Item['attempts'][number]>('SELECT * FROM attempts WHERE run_id=?', row.id)
    for (const attempt of attempts) {
      if (attempt.state === 'grading' || one('SELECT 1 FROM voice_sessions WHERE attempt_id=? AND status != ?', attempt.id, 'closed'))
        throw new AppError(409, 'Finish live calls and wait for marking to complete before exporting.')
      attempt.restart = one('SELECT previous_id,part,writing FROM exam_restarts WHERE attempt_id=?', attempt.id)
      attempt.report = embedded(attempt.report)
      attempt.plays = all('SELECT part,clip,plays FROM listening_plays WHERE attempt_id=?', attempt.id)
      attempt.turns = all('SELECT id,part,role,at,text,media_id,duration FROM turns WHERE attempt_id=?', attempt.id)
      if (attempt.paper === 'speaking') attempt.phase = input.phases[attempt.id]
      for (const turn of attempt.turns) if (turn.media_id) add(turn.media_id)
    }
    return { ...row, id: subset ? randomUUID() : row.id, previous_attempt: subset ? null : row.previous_attempt,
      original: subset ? null : row.original, scope, units, attempts }
  })
  const voices: Record<string, string> = {}
  if (runs.some(item => item.units.some(unit => unit.paper === 'speaking' && item.source === 'ai'))) {
    for (const row of all<{ key: string; value: string }>("SELECT key,value FROM settings WHERE key LIKE 'voice:%'")) {
      const id = asset.exec(row.value)?.[1]
      if (!id || input.target !== 'all' && !files.has(id)) continue
      add(id)
      voices[row.key] = id
    }
  }
  const key = input.key ? apiKey() : undefined
  if (input.key && !keyType.safeParse(key).success) throw new AppError(400, 'No accessible API key to export.')
  const settings = input.settings ? { ...input.browser, budget: getUsage().budget, models: selectedModels(),
    usage: all("SELECT * FROM usage WHERE state IN ('estimated','metered')") } : undefined
  const media = [...files.values()].map(item => {
    try { return { ...item, size: statSync(paths.get(item.id)!).size } }
    catch { throw new AppError(409, 'A saved recording or image is missing. Restore the original media before exporting.') }
  })
  const manifest = manifestType.parse({ runs, media, settings, key, voices })
  return { manifest, files: media.map(item => ({ path: paths.get(item.id)!, size: item.size })) }
}

export async function exportBackup(value: unknown) {
  const input = requestType.parse(value)
  const { manifest, files } = transaction(() => snapshot(input))
  return encryptFile(input.password, manifest, files)
}

function requiredMedia(items: Item[], voices: Record<string, string>) {
  const ids = new Set(Object.values(voices))
  function inspect(value: string) {
    return JSON.parse(value, (name, field) => {
      if (name === 'url') {
        const match = typeof field === 'string' && asset.exec(field)
        if (!match) throw invalid()
        ids.add(match[1])
      }
      return field
    })
  }
  for (const item of items) {
    const { scope } = item
    const expected = unitsFor(scope)
    if ((scope.mode === 'exam') !== !scope.paper || (scope.mode === 'exercise' || scope.mode === 'review') !== !!scope.part ||
      expected.length !== item.units.length || !expected.every(t => item.units.some(u => u.paper === t.paper && u.part === t.part))) throw invalid()
    for (const unit of item.units) {
      if (!unit.content && unit.state === 'error') continue
      if (!unit.content) throw invalid()
      const content = inspect(unit.content)
      if (!content || content.paper !== unit.paper || content.part !== unit.part ||
        !['clips','passages','questions','writing'].every(name => Array.isArray(content[name]))) throw invalid()
    }
    for (const attempt of item.attempts) {
      if (!item.units.some(unit => unit.paper === attempt.paper)) throw invalid()
      if (attempt.restart) {
        const { part, writing } = attempt.restart
        if (part && !item.units.some(u => u.paper === attempt.paper && u.part === part)) throw invalid()
        if (writing) {
          const retained = inspect(writing)
          if (attempt.paper !== 'writing' || !part || retained?.part !== 3 - part) throw invalid()
        }
      }
      z.record(text, text).parse(JSON.parse(attempt.answers))
      z.array(text).parse(JSON.parse(attempt.marked))
      if (attempt.report) {
        const report = inspect(attempt.report)
        if (!Array.isArray(report?.parts) || !Array.isArray(report.skills)) throw invalid()
      }
      for (const turn of attempt.turns) if (turn.media_id) ids.add(turn.media_id)
    }
  }
  return ids
}

function insertItem(item: Item, phases: Record<string, number>) {
  run('INSERT INTO runs (id,source,scope,created_at,level) VALUES (?,?,?,?,?)', item.id, item.source, JSON.stringify(item.scope), item.created_at, (item as { level?: string }).level ?? 'b2')
  for (const unit of item.units) run('INSERT INTO units VALUES (?,?,?,?,?,?)',
    item.id, unit.paper, unit.part, unit.state, unit.content, unit.error)
  for (const a of item.attempts) {
    // An expired imported timer must not trigger paid grading in the background.
    const expired = a.state === 'active' && a.ends_at !== null && a.ends_at <= Date.now()
    const state = expired || a.state === 'grading' ? 'submitted' : a.state
    run('INSERT INTO attempts (id,run_id,paper,state,started_at,ends_at,listening_at,answers,marked,report,error,submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      a.id, item.id, a.paper, state, a.started_at, a.ends_at, a.listening_at, a.answers, a.marked, a.report,
      expired ? 'Time expired during transfer. Select Retry marking to review your saved answers.' : a.error,
      expired ? new Date(a.ends_at!).toISOString() : a.submitted_at)
    if (a.phase !== undefined) phases[a.id] = a.phase
    for (const p of a.plays) run('INSERT INTO listening_plays VALUES (?,?,?,?)', a.id, p.part, p.clip, p.plays)
    for (const t of a.turns) run('INSERT INTO turns (id,attempt_id,part,role,at,text,media_id,duration) VALUES (?,?,?,?,?,?,?,?)',
      t.id, a.id, t.part, t.role, t.at, t.text, t.media_id, t.duration)
  }
}

function commit(manifest: Manifest, items: Item[], media: MediaRow[], options: ImportOptions) {
  const phases: Record<string, number> = {}
  const settings = options.settings ? manifest.settings : undefined
  const key = options.key ? manifest.key : undefined
  transaction(() => {
    for (const m of media) {
      run('INSERT INTO media (id,mime,owner,duration,segments) VALUES (?,?,?,?,?)', m.id, m.mime, m.owner, m.duration, JSON.stringify(m.segments))
    }
    for (const item of items) insertItem(item, phases)
    for (const item of items) {
      for (const a of item.attempts) {
        if (!a.restart) continue
        const { previous_id, part, writing } = a.restart
        const previous = previous_id && one("SELECT 1 FROM attempts WHERE id=? AND paper=? AND state='graded'", previous_id, a.paper)
        run('INSERT INTO exam_restarts (attempt_id, previous_id, part, writing) VALUES (?,?,?,?)',
          a.id, previous ? previous_id : null, part, writing)
      }
      if (item.original && one('SELECT 1 FROM runs WHERE id=?', item.original)) {
        run('INSERT INTO material_links VALUES (?,?)', item.id, item.original)
      }
      if (item.previous_attempt && one("SELECT 1 FROM attempts WHERE id=? AND paper='writing'", item.previous_attempt)) {
        run('UPDATE runs SET previous_attempt=? WHERE id=?', item.previous_attempt, item.id)
      }
    }
    assignMaterialNumbers()
    for (const [name, id] of Object.entries(manifest.voices)) {
      run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', name, urlFor(id))
    }
    if (settings) {
      setBudget(settings.budget)
      run("INSERT OR REPLACE INTO settings (key,value) VALUES ('model-choices',?)", JSON.stringify(settings.models))
      for (const event of settings.usage) run('INSERT OR IGNORE INTO usage (id,month,kind,amount,state,created_at) VALUES (?,?,?,?,?,?)',
        event.id, event.month, event.kind, event.amount, event.state, event.created_at)
    }
    if (key) setApiKey(key)
  })
  return {
    added: items.length, skipped: manifest.runs.length - items.length, assets: media.length, keyImported: !!key, phases,
    browser: settings ? { theme: settings.theme, speed: settings.speed } : undefined,
    installVoices: settings?.models.synthesis === localModel && !localVoicesInstalled(),
  }
}

async function restore(value: unknown, path: string, size: number, options: ImportOptions) {
  const manifest = manifestType.parse(value)
  const items = manifest.runs.filter(item => !one('SELECT 1 FROM runs WHERE id=?', item.id))
  const needed = requiredMedia(items, manifest.voices)
  const ids = new Set(manifest.media.map(m => m.id))
  if (ids.size !== manifest.media.length || [...needed].some(id => !ids.has(id)) ||
      manifest.media.reduce((total, m) => total + m.size, 0) !== size) throw invalid()
  const folder = resolve(dataDir, 'media')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const created: string[] = []
  const media: MediaRow[] = []
  try {
    let offset = 0
    for (const file of manifest.media) {
      const start = offset
      offset += file.size
      if (!needed.has(file.id)) continue
      const target = join(folder, file.id)
      const existing = one<{ mime: string; owner: string | null }>('SELECT mime,owner FROM media WHERE id=?', file.id)
      if (existing) {
        if (existing.mime !== file.mime || existing.owner !== file.owner || statSync(target).size !== file.size) throw invalid()
        continue
      }
      const staged = join(dirname(path), file.id)
      await pipeline(createReadStream(path, { start, end: offset - 1 }), createWriteStream(staged, { flags: 'wx', mode: 0o600 }))
      // Publish without ever overwriting an existing media file.
      await link(staged, target)
      created.push(target)
      media.push(file)
    }
    return commit(manifest, items, media, options)
  } catch (error) {
    await Promise.all(created.map(file => unlink(file).catch(() => undefined)))
    throw error
  }
}

let transferring = false
export async function transfer(request: Request, action: string) {
  if (transferring) throw new AppError(409, 'Another transfer is in progress.')
  transferring = true
  try {
    if (action === 'export' && request.headers.get('content-type')?.startsWith('application/json')) {
      const body = await request.text()
      if (body.length > 1_000_000) throw invalid()
      return await exportBackup(JSON.parse(body))
    }
    if (action === 'import') return Response.json(await decryptFile(request, restore), { headers: { 'Cache-Control': 'no-store' } })
    throw invalid()
  } finally { transferring = false }
}
