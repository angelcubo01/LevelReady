import { setTimeout as wait } from 'node:timers/promises'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Usage } from './exam'
import { acting, practiceContext } from './multiacademy/practice-context'
import { migrateMultiacademy } from './multiacademy/migrations'

export const dataDir = resolve(process.env.B2_DATA_DIR ?? 'data')
export const now = () => new Date().toISOString()
export const toJson = (value: unknown) => JSON.stringify(value)
export function fromJson<T>(value: string): T { return JSON.parse(value) as T }

const runtime = globalThis as typeof globalThis & { b2Database?: DatabaseSync }
export function database() {
  if (runtime.b2Database) return runtime.b2Database
  mkdirSync(dataDir, { recursive: true })
  // Keep the original file and its WAL together for existing installations.
  const legacy = resolve(dataDir, 'studio.sqlite')
  const db = new DatabaseSync(existsSync(legacy) ? legacy : resolve(dataDir, 'b2ready.sqlite'))
  db.function('practice_user', () => practiceContext()?.userId ?? null)
  db.function('practice_academy', () => practiceContext()?.academyId ?? null)
  db.function('practice_actor', () => practiceContext()?.actorId ?? practiceContext()?.userId ?? null)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  db.exec([
    'CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, source TEXT NOT NULL, scope TEXT NOT NULL, created_at TEXT NOT NULL, previous_attempt TEXT)',
    'CREATE TABLE IF NOT EXISTS units (run_id TEXT REFERENCES runs(id) ON DELETE CASCADE, paper TEXT, part INTEGER, state TEXT NOT NULL, content TEXT, error TEXT, PRIMARY KEY(run_id, paper, part))',
    'CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), paper TEXT NOT NULL, state TEXT NOT NULL, started_at INTEGER NOT NULL, ends_at INTEGER, listening_at INTEGER, answers TEXT NOT NULL, marked TEXT NOT NULL, report TEXT, error TEXT, submitted_at TEXT, UNIQUE(run_id, paper))',
    'CREATE TABLE IF NOT EXISTS exam_restarts (attempt_id TEXT PRIMARY KEY REFERENCES attempts(id) ON DELETE CASCADE, previous_id TEXT REFERENCES attempts(id) ON DELETE SET NULL, part INTEGER, writing TEXT)',
    'CREATE TABLE IF NOT EXISTS demo_ai_marking (attempt_id TEXT PRIMARY KEY REFERENCES attempts(id) ON DELETE CASCADE)',
    'CREATE TABLE IF NOT EXISTS material_links (run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE, original_id TEXT NOT NULL REFERENCES runs(id))',
    'CREATE TABLE IF NOT EXISTS material_numbers (series TEXT NOT NULL, number INTEGER NOT NULL, run_id TEXT UNIQUE REFERENCES runs(id) ON DELETE SET NULL, PRIMARY KEY(series, number))',
    'CREATE TABLE IF NOT EXISTS listening_plays (attempt_id TEXT REFERENCES attempts(id) ON DELETE CASCADE, part INTEGER, clip TEXT, plays INTEGER NOT NULL CHECK (plays BETWEEN 1 AND 2), PRIMARY KEY(attempt_id, part, clip))',
    'CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, mime TEXT NOT NULL, owner TEXT, duration REAL NOT NULL, segments TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS turns (id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id), part INTEGER NOT NULL, role TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL, media_id TEXT REFERENCES media(id), duration REAL)',
    'CREATE INDEX IF NOT EXISTS turns_attempt ON turns(attempt_id, at)',
    'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS usage (id TEXT PRIMARY KEY, month TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS voice_sessions (id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id), ledger_id TEXT NOT NULL REFERENCES usage(id), ends_at INTEGER NOT NULL, status TEXT NOT NULL, cost REAL NOT NULL DEFAULT 0)',
    "UPDATE units SET state = 'queued', error = NULL WHERE state = 'generating'",
    "UPDATE attempts SET state = 'submitted' WHERE state = 'grading'",
    "UPDATE usage SET state = 'estimated' WHERE state = 'reserved' AND id NOT IN (SELECT ledger_id FROM voice_sessions WHERE status = 'active')",
    'PRAGMA user_version = 3',
  ].join(';\n'))
  // Each exam keeps the level (B1, B2 or C1) it was created with. Older exams are B2.
  if (!(db.prepare('PRAGMA table_info(runs)').all() as { name: string }[]).some(column => column.name === 'level')) {
    db.exec("ALTER TABLE runs ADD COLUMN level TEXT NOT NULL DEFAULT 'b2' CHECK(level IN ('b1','b2','c1'))")
  }
  // Installations that already use accounts receive later schema versions automatically.
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='multiacademy_migrations'").get()) migrateMultiacademy(db)
  assignMaterialNumbers(db)
  runtime.b2Database = db
  return db
}
// Backfill original material in creation order. Retakes use the original's number.
// Deleted rows retain only their series and number so a printed reference is never reused.
export function assignMaterialNumbers(db = database()) {
  db.exec(`
    WITH missing AS (
      SELECT r.id, r.created_at, r.rowid AS position,
        CASE WHEN json_extract(r.scope, '$.mode') = 'exam' THEN 'exam' ELSE 'practice' END
          ${db.prepare("SELECT 1 FROM sqlite_schema WHERE name='live_workspace'").get() ?
    "|| COALESCE((SELECT ':' || o.user_id FROM run_ownership o WHERE o.run_id=r.id AND o.user_id<>'personal-workspace-owner'), '')" : ''}
          AS series
      FROM runs r
      WHERE NOT EXISTS (SELECT 1 FROM material_links WHERE run_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM material_numbers WHERE run_id = r.id)
    ), totals AS (
      SELECT series, MAX(number) AS last FROM material_numbers GROUP BY series
    )
    INSERT INTO material_numbers (series, number, run_id)
    SELECT series, COALESCE(last, 0) + ROW_NUMBER() OVER (PARTITION BY series ORDER BY created_at, position), id
    FROM missing LEFT JOIN totals USING (series)
  `)
}

export function one<T>(sql: string, ...args: SQLInputValue[]) { return database().prepare(sql).get(...args) as T | undefined }
export function all<T>(sql: string, ...args: SQLInputValue[]) { return database().prepare(sql).all(...args) as T[] }
export function run(sql: string, ...args: SQLInputValue[]) { return database().prepare(sql).run(...args) }
export function transaction<T>(callback: () => T): T {
  const db = database()
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = callback()
    db.exec('COMMIT')
    return value
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'request') { super(message) }
}

export const PRICE_DATE = '2026-12-26'
const fx = Number(process.env.B2_USD_PER_EUR)
export const usdToEur = (usd: number) => usd / (Number.isFinite(fx) && fx > 0 ? fx : 1.0695)
const micro = (euros: number) => Math.ceil(Math.max(0, euros) * 1_000_000)
function monthKey() {
  const fields = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Europe/Madrid' }).formatToParts(new Date())
  return fields.find(field => field.type === 'year')!.value + '-' + fields.find(field => field.type === 'month')!.value
}
function budgetMicros() {
  const context = practiceContext()
  if (context) return one<{ monthly_budget_micros: number }>('SELECT monthly_budget_micros FROM academies WHERE id=?', context.academyId)?.monthly_budget_micros ?? 0
  const configured = Number(one<{ value: string }>("SELECT value FROM settings WHERE key = 'budget'")?.value ?? process.env.B2_MONTHLY_BUDGET_EUR ?? '5')
  return micro(Number.isFinite(configured) && configured >= 0 ? configured : 5)
}
export function setBudget(budget: number) {
  run("INSERT INTO settings (key, value) VALUES ('budget', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", budget.toFixed(2))
}
export function getUsage(): Usage {
  const month = monthKey()
  const context = practiceContext()
  const rows = all<{ kind: string; amount: number; state: string; created_at: string }>(`SELECT u.kind,u.amount,u.state,u.created_at FROM usage u
    WHERE u.month=? ${context ? 'AND u.id IN (SELECT usage_id FROM personal_usage WHERE academy_id=?)' : ''} ORDER BY u.created_at DESC`,
    month, ...(context ? [context.academyId] : []))
  const recorded = context ? manualExpenses(month, context.academyId) : 0
  return {
    month, budget: budgetMicros() / 1e6,
    used: rows.reduce((sum, item) => sum + (item.state === 'reserved' ? 0 : item.amount / 1_000_000), recorded / 1e6),
    reserved: rows.reduce((sum, item) => sum + (item.state === 'reserved' ? item.amount / 1_000_000 : 0), 0),
    events: rows.slice(0, 60).map(item => ({ kind: item.kind, amount: item.amount / 1_000_000, state: item.state, at: item.created_at })),
  }
}
function manualExpenses(month: string, academyId: string) {
  if (!one("SELECT 1 FROM sqlite_schema WHERE name='academy_expenses'")) return 0
  return one<{ amount: number }>(`SELECT COALESCE(SUM(amount_micros),0) AS amount FROM academy_expenses
    WHERE academy_id=? AND expense_date LIKE ? AND voided_at IS NULL`, academyId, month + '-%')!.amount
}

function budgetBalances(month: string) {
  const context = practiceContext()
  const usage = context ? 'usage u JOIN personal_usage p ON p.usage_id=u.id' : 'usage u'
  const { used, reserved } = one<{ used: number; reserved: number }>(`SELECT
    COALESCE(SUM(u.amount) FILTER (WHERE u.state<>'reserved'),0) AS used,
    COALESCE(SUM(u.amount) FILTER (WHERE u.state='reserved'),0) AS reserved
    FROM ${usage} WHERE u.month=? ${context ? 'AND p.academy_id=?' : ''}`, month, ...(context ? [context.academyId] : []))!
  const academy = budgetMicros() - used - (context ? manualExpenses(month, context.academyId) : 0)
  const cap = context && one<{ month_limit_micros: number }>('SELECT month_limit_micros FROM budget_limits WHERE academy_id=? AND user_id=?', context.academyId, acting()!)
  if (!context || !cap) return { academy, academyReserved: reserved, account: Infinity, accountReserved: 0 }
  const individual = one<{ used: number; reserved: number }>(`SELECT
    COALESCE(SUM(u.amount) FILTER (WHERE u.state<>'reserved'),0) AS used,
    COALESCE(SUM(u.amount) FILTER (WHERE u.state='reserved'),0) AS reserved
    FROM usage u JOIN personal_usage p ON p.usage_id=u.id WHERE u.month=? AND p.academy_id=? AND p.user_id=?`,
    month, context.academyId, acting()!)!
  return { academy, academyReserved: reserved, account: cap.month_limit_micros - individual.used, accountReserved: individual.reserved }
}

export function aiBudgetAvailable() {
  const { academy, academyReserved, account, accountReserved } = budgetBalances(monthKey())
  return academy > academyReserved && account > accountReserved
}

export function requireAiBudget(euros: number, month = monthKey()) {
  const amount = micro(euros)
  const { academy, academyReserved, account, accountReserved } = budgetBalances(month)
  if (amount > account || account <= 0) throw new AppError(402, 'This exceeds the remaining budget for your account.', 'account-budget')
  if (amount > academy) throw new AppError(402, 'This exceeds the remaining budget.', 'budget')
  if (amount > account - accountReserved || amount > academy - academyReserved) {
    throw new AppError(409, 'Another request is using the available budget. Try again when it finishes.', 'reserved')
  }
}

export function reserve(kind: string, euros: number) {
  return transaction(() => {
    const month = monthKey()
    const context = practiceContext()
    if (context && !one(`SELECT 1 FROM users u JOIN academies a ON a.id=u.academy_id
      JOIN academy_settings s ON s.academy_id=a.id JOIN api_credentials c ON c.id=s.credential_id
      WHERE u.id=? AND a.id=? AND u.active=1 AND a.active=1 AND c.active=1 AND u.ai_blocked=0
      ${one("SELECT 1 FROM sqlite_schema WHERE name='academy_expenses'") ? 'AND s.api_enabled=1' : ''}`, acting()!, context.academyId)) {
      throw new AppError(403, 'AI is unavailable for this account or academy.', 'credential')
    }
    requireAiBudget(euros, month)
    const id = randomUUID()
    run("INSERT INTO usage (id, month, kind, amount, state, created_at) VALUES (?, ?, ?, ?, 'reserved', ?)", id, month, kind, micro(euros), now())
    return id
  })
}
export function settle(id: string, euros: number, state: 'metered' | 'estimated' = 'metered') {
  run("UPDATE usage SET amount = ?, state = ? WHERE id = ? AND state = 'reserved'", micro(euros), state, id)
}
export function settleUncertain(id: string) { run("UPDATE usage SET state = 'estimated' WHERE id = ? AND state = 'reserved'", id) }

export function providerFailure(error: unknown): AppError {
  if (error instanceof AppError) return error
  const details = error as { status?: number; code?: string }
  // Provider errors carry an HTTP status. Anything else is probably a bug in this app, so keep a trace of it.
  // Cancelling work on purpose (deleting an exam, stopping a job) is not a failure.
  const cancelled = error instanceof Error && (error.name === 'AbortError' || /abort/i.test(error.name + ' ' + error.message))
  if (typeof details?.status !== 'number' && !cancelled) console.error('[B2] Unexpected background error', error instanceof Error ? error.stack ?? error.message : 'unknown')
  if (details?.status === 401 || details?.status === 403) return new AppError(400, 'Check your API key and model access in your OpenAI project.', 'credential')
  if (details?.status === 429) {
    if (['insufficient_quota', 'billing_hard_limit_reached'].includes(details.code ?? '')) return new AppError(429, 'Check your OpenAI balance.', 'quota')
    return new AppError(429, 'OpenAI temporarily limited requests. Try again shortly.', 'rate')
  }
  if (details?.status === 404) return new AppError(400, 'The selected model is unavailable for this OpenAI project.', 'credential')
  if (details?.status && details.status < 500 && ![408, 409].includes(details.status)) return new AppError(400, 'The selected model declined this request. Check your model settings.')
  return new AppError(502, 'The AI service could not complete the request. Your progress is saved.', 'provider')
}

export async function retryTemporary<T>(action: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const deadline = Date.now() + 100_000
  let attempt = 0
  for (;;) {
    signal?.throwIfAborted()
    try { return await action() }
    catch (error) {
      if (!(error instanceof AppError)) throw error
      // A concurrent job can temporarily hold more than it ultimately costs.
      if (error.code === 'reserved' && Date.now() < deadline) {
        await wait(1000, undefined, { signal })
        continue
      }
      if (attempt >= 2 || (error.status !== 429 && error.status < 500) || error.code === 'quota') throw error
      const delay = error.status === 429 ? 3000 : 800
      await wait(delay * 3 ** attempt + Math.random() * 500, undefined, { signal })
      attempt++
    }
  }
}

export async function paid<T>(kind: string, upperEur: number, action: () => Promise<{ value: T; eur?: number; estimated?: boolean }>): Promise<T> {
  const id = reserve(kind, upperEur)
  try {
    const result = await action()
    settle(id, result.eur ?? upperEur, result.estimated || result.eur === undefined ? 'estimated' : 'metered')
    return result.value
  } catch (error) {
    const status = (error as { status?: number })?.status
    if (status && status >= 400 && status < 500 && !(error instanceof AppError)) settle(id, 0)
    else settleUncertain(id)
    throw providerFailure(error)
  }
}
