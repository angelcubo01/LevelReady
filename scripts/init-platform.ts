import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { createMigrationBackup, legacyDatabasePath } from '../lib/migration-backup'
import { hashPassword } from '../lib/multiacademy/auth'
import { newTemporaryPassword } from '../lib/multiacademy/legacy-migration'
import { initializePlatform } from '../lib/multiacademy/platform-installation'

async function main() {
  const [mode, destination, ...extra] = process.argv.slice(2)
  const reset = mode === '--reset-admin'
  if ((!reset && mode !== '--confirm-offline') || extra.length || (reset && destination)) {
    throw new Error('Usage: npm run init:platform -- --confirm-offline [backup-directory] or npm run init:platform -- --reset-admin')
  }
  const source = resolve(process.env.B2_DATA_DIR ?? 'data')
  const email = z.email().max(254).parse(process.env.B2_PLATFORM_ADMIN_EMAIL ?? 'admin@levelready.local').toLowerCase()
  const db = new DatabaseSync(await legacyDatabasePath(source))
  let loginFile: string | undefined
  let committed = false
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=1000; BEGIN IMMEDIATE')
    const initialized = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='live_workspace'").get() && db.prepare('SELECT 1 FROM live_workspace').get()
    if (initialized && !reset) {
      console.log('The real platform is already configured.')
      return
    }
    if (reset && !initialized) throw new Error('Initialize the real platform first.')
    const backup = reset ? undefined : destination ? resolve(destination) : join(dirname(source), basename(source) + '-pre-migration-' + randomUUID())
    if (backup) await createMigrationBackup(source, backup)
    const password = newTemporaryPassword()
    const hash = await hashPassword(password)
    if (reset) {
      const updated = db.prepare("UPDATE users SET password_hash=?,must_change_password=1 WHERE email=? AND role='SUPER_ADMIN' AND active=1 RETURNING id").get(hash, email)
      if (!updated) throw new Error('Active platform administrator not found. Check B2_PLATFORM_ADMIN_EMAIL.')
      db.prepare("INSERT INTO audit_logs (id,actor_id,action,result,created_at) VALUES (?,NULL,'platform_password_reset','completed',?)")
        .run(randomUUID(), new Date().toISOString())
    } else initializePlatform(db, email, hash)
    const filename = join(source, 'platform-admin-login-' + randomUUID() + '.txt')
    await writeFile(filename, 'Email: ' + email + '\nTemporary password: ' + password + '\n', { flag: 'wx', mode: 0o600 })
    loginFile = filename
    db.exec('COMMIT')
    committed = true
    if (backup) console.log('Real platform initialized. Pre-installation backup: ' + backup)
    console.log('Temporary administrator sign-in details: ' + loginFile)
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
    if (!committed && loginFile) await rm(loginFile, { force: true })
  }
}

try { await main() }
catch (error) {
  console.error(error instanceof Error ? error.message : 'Platform initialization failed.')
  process.exitCode = 1
}
