import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { assignMaterialNumbers } from '../db'
import { migrateMultiacademy } from './migrations'
import { openAIKeyPattern, sealCredential, windowsProtection } from './secrets'
import { personalAcademyId, personalOwnerId, type PersonalWorkspace } from './workspace'

export const defaultPersonalEmail = 'personal-owner@b2ready.local'
export const newTemporaryPassword = () => randomBytes(24).toString('base64url')

export function readMigrationState(db: DatabaseSync) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='personal_workspace'").get()) return undefined
  return db.prepare('SELECT * FROM personal_workspace WHERE singleton=1').get() as PersonalWorkspace | undefined
}

export function readLegacyCredential(source: string) {
  const windows = process.platform === 'win32'
  const path = join(source, windows ? 'api-key.dpapi' : 'api-key.local')
  if (!existsSync(path)) return undefined
  if (!lstatSync(path).isFile()) throw new Error('The saved credential must be a regular file.')
  const stored = readFileSync(path, 'utf8').trim()
  const secret = windows ? windowsProtection(stored, true) : stored
  if (!openAIKeyPattern.test(secret)) throw new Error('The saved credential is invalid.')
  const id = randomUUID()
  return { id, encrypted: windows ? Buffer.from('dpapi:' + stored) : sealCredential(secret, id), lastFour: secret.slice(-4) }
}

function assertLegacySchema(db: DatabaseSync) {
  const required = ['runs', 'units', 'attempts', 'media', 'turns', 'settings', 'usage']
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name))
  const missing = required.filter(table => !tables.has(table))
  if (missing.length) throw new Error('Unsupported LevelReady database. Missing tables: ' + missing.join(', '))
}

export function migrationSummary(db: DatabaseSync, source: string) {
  const workspace = readMigrationState(db)
  if (!workspace) throw new Error('Personal Workspace is not configured.')
  const counts = db.prepare(`SELECT
    (SELECT COUNT(*) FROM run_ownership WHERE academy_id=:academy AND user_id=:owner) AS runs,
    (SELECT COUNT(*) FROM attempts a JOIN run_ownership o ON o.run_id=a.run_id WHERE o.academy_id=:academy AND o.user_id=:owner) AS attempts,
    (SELECT COUNT(*) FROM attempts a JOIN run_ownership o ON o.run_id=a.run_id WHERE o.academy_id=:academy AND o.user_id=:owner AND a.report IS NOT NULL) AS results,
    (SELECT COUNT(*) FROM personal_media WHERE academy_id=:academy AND user_id=:owner) AS media,
    (SELECT COUNT(*) FROM personal_usage WHERE academy_id=:academy AND user_id=:owner) AS usage,
    EXISTS(SELECT 1 FROM academy_settings WHERE academy_id=:academy AND credential_id IS NOT NULL) AS credential`)
    .get({ academy: workspace.academy_id, owner: workspace.owner_id })
  const assets = db.prepare('SELECT media_id FROM personal_media WHERE academy_id=? AND user_id=?').all(workspace.academy_id, workspace.owner_id)
  const missingMedia = assets.filter(({ media_id }) => {
    if (typeof media_id !== 'string' || !/^[a-f0-9-]{36}$/i.test(media_id)) return true
    const stat = lstatSync(join(source, 'media', media_id), { throwIfNoEntry: false })
    return !stat?.isFile()
  }).length
  return { ...counts, missingMedia, ownerEmail: String(db.prepare('SELECT email FROM users WHERE id=?').get(workspace.owner_id)?.email) }
}

export function migrateLegacyData(db: DatabaseSync, options: {
  email: string
  passwordHash: string
  credential?: ReturnType<typeof readLegacyCredential>
}) {
  if (readMigrationState(db)) return false
  assertLegacySchema(db)
  const createdAt = new Date().toISOString()
  migrateMultiacademy(db, () => {
    if (db.prepare('SELECT 1 FROM run_ownership LIMIT 1').get()) throw new Error('The database already contains exams with an assigned owner.')
    const rawBudget = db.prepare("SELECT value FROM settings WHERE key='budget'").get()?.value
    const budget = Number(rawBudget ?? process.env.B2_MONTHLY_BUDGET_EUR ?? '5')
    const budgetMicros = Number.isSafeInteger(Math.round(budget * 1_000_000)) && budget >= 0 ? Math.round(budget * 1_000_000) : 5_000_000
    db.prepare(`INSERT INTO academies (id,name,code,contact_email,country,created_at,monthly_budget_micros,max_students)
      VALUES (?, 'Personal Workspace', 'PERSONAL', ?, '', ?, ?, 1)`).run(personalAcademyId, options.email, createdAt, budgetMicros)
    db.prepare(`INSERT INTO users (id,academy_id,email,first_name,last_name,role,password_hash,created_at)
      VALUES (?,?,?,'Personal','Owner','STUDENT',?,?)`).run(personalOwnerId, personalAcademyId, options.email, options.passwordHash, createdAt)
    db.prepare('INSERT INTO user_preferences (user_id) VALUES (?)').run(personalOwnerId)
    db.prepare('INSERT INTO personal_workspace VALUES (1,?,?,?)').run(personalAcademyId, personalOwnerId, createdAt)
    db.prepare('INSERT INTO run_ownership SELECT id,?,? FROM runs').run(personalAcademyId, personalOwnerId)
    db.prepare('INSERT INTO personal_media SELECT id,?,? FROM media').run(personalAcademyId, personalOwnerId)
    db.prepare('INSERT INTO personal_usage SELECT id,?,? FROM usage').run(personalAcademyId, personalOwnerId)
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='material_numbers' AND type='table'").get()) assignMaterialNumbers(db)
    const key = options.credential
    if (key) db.prepare('INSERT INTO api_credentials (id,encrypted_value,last_four,updated_at) VALUES (?,?,?,?)')
      .run(key.id, key.encrypted, key.lastFour, createdAt)
    const modelSetting = db.prepare("SELECT value FROM settings WHERE key='model-choices' AND json_valid(value)").get()?.value
    db.prepare('INSERT INTO academy_settings (academy_id,credential_id,settings_json) VALUES (?,?,?)')
      .run(personalAcademyId, key?.id ?? null, JSON.stringify(modelSetting ? { models: JSON.parse(String(modelSetting)) } : {}))
    db.prepare("INSERT INTO audit_logs (id,academy_id,action,result,created_at) VALUES (?,?,'legacy_migration','completed',?)")
      .run(randomUUID(), personalAcademyId, createdAt)
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('The database contains broken record links. Migration was rolled back.')
  })
  return true
}

