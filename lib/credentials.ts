import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { AppError, dataDir, one } from './db'
import { liveWorkspace, personalWorkspace } from './multiacademy/workspace'
import { acting, practiceContext } from './multiacademy/practice-context'
import { openAIKeyPattern, openCredential, windowsProtection } from './multiacademy/secrets'

const windows = process.platform === 'win32'
const file = join(dataDir, windows ? 'api-key.dpapi' : 'api-key.local')
let saved: string | undefined
let personalCredential: { id: string; payload: Buffer; key: string } | undefined

function protect(value: string, decrypt = false) {
  return windows ? windowsProtection(value, decrypt) : value
}

function scopedCredential(academyId: string) {
  const context = practiceContext()
  // A teacher marking a student's work uses the teacher's own permission to use AI.
  const blocked = one("SELECT 1 FROM pragma_table_info('users') WHERE name='ai_blocked'") ? 'AND u.ai_blocked=0' : ''
  const user = context ? 'AND EXISTS (SELECT 1 FROM users u WHERE u.id=? AND u.academy_id=a.id AND u.active=1 ' + blocked + ')' : ''
  const enabled = one("SELECT 1 FROM sqlite_schema WHERE name='academy_expenses'") ? 'AND s.api_enabled=1' : ''
  return one<{ id: string; encrypted_value: Uint8Array }>(`SELECT c.id, c.encrypted_value FROM academy_settings s
    JOIN api_credentials c ON c.id=s.credential_id JOIN academies a ON a.id=s.academy_id
    WHERE a.id=? AND a.active=1 AND c.active=1 ${enabled} ${user}`, academyId, ...(context ? [acting()!] : []))
}

function credentialAcademy() {
  return practiceContext()?.academyId ?? (liveWorkspace() ? undefined : personalWorkspace()?.academy_id)
}

export function hasSavedKey() {
  const academyId = credentialAcademy()
  return academyId ? Boolean(scopedCredential(academyId)) : !liveWorkspace() && existsSync(file)
}

export function apiKey() {
  const academyId = credentialAcademy()
  if (academyId) {
    const credential = scopedCredential(academyId)
    if (!credential) { personalCredential = undefined; return '' }
    const payload = Buffer.from(credential.encrypted_value)
    if (personalCredential?.id === credential.id && personalCredential.payload.equals(payload)) return personalCredential.key
    try {
      const key = openCredential(payload, credential.id)
      personalCredential = { id: credential.id, payload, key }
      return key
    } catch { personalCredential = undefined; return '' }
  }
  if (liveWorkspace()) return ''
  if (saved === undefined && hasSavedKey()) {
    try { saved = protect(readFileSync(file, 'utf8'), true) }
    catch { saved = '' }
  }
  return saved || process.env.OPENAI_API_KEY?.trim() || ''
}

export function setApiKey(input: string | null) {
  if (liveWorkspace() || personalWorkspace()) throw new AppError(403, 'Credential changes require platform administration.')
  if (input === null) {
    rmSync(file, { force: true })
    saved = undefined
    return
  }
  const key = input.trim()
  if (!openAIKeyPattern.test(key)) throw new AppError(400, 'Enter a complete OpenAI API key starting with sk-.')
  const encoded = protect(key)
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const temp = file + '.' + randomUUID()
  try {
    writeFileSync(temp, encoded, { mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
    saved = key
  } finally { rmSync(temp, { force: true }) }
}
