import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { createMigrationBackup, legacyDatabasePath } from '../lib/migration-backup'
import { hashPassword } from '../lib/multiacademy/auth'
import { defaultPersonalEmail, migrateLegacyData, migrationSummary, newTemporaryPassword, readLegacyCredential, readMigrationState } from '../lib/multiacademy/legacy-migration'

async function main() {
  const [mode, destination, ...extras] = process.argv.slice(2)
  if (extras.length || (mode !== '--confirm-offline' && mode !== '--reset-owner') || (mode === '--reset-owner' && destination)) {
    throw new Error('Usage: npm run migrate:legacy -- --confirm-offline [new-backup-directory] or npm run migrate:legacy -- --reset-owner')
  }
  const source = resolve(process.env.B2_DATA_DIR ?? 'data')
  const path = await legacyDatabasePath(source)
  const db = new DatabaseSync(path)
  let loginFile: string | undefined
  let committed = false
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=1000; BEGIN IMMEDIATE;')
    const existing = readMigrationState(db)
    if (existing && mode !== '--reset-owner') {
      console.log('Personal Workspace is already migrated.')
      console.log(migrationSummary(db, source))
      return
    }
    if (!existing && mode === '--reset-owner') throw new Error('Migrate the database before resetting the owner password.')
    const email = existing
      ? String(db.prepare('SELECT email FROM users WHERE id=?').get(existing.owner_id)?.email)
      : z.email().max(254).parse(process.env.B2_PERSONAL_OWNER_EMAIL ?? defaultPersonalEmail).toLowerCase()
    const password = newTemporaryPassword()
    const passwordHash = await hashPassword(password)
    if (!existing) {
      const backup = destination ? resolve(destination) : join(dirname(source), basename(source) + '-pre-migration-' + randomUUID())
      await createMigrationBackup(source, backup)
      console.log('Pre-migration backup: ' + backup)
      migrateLegacyData(db, { email, passwordHash, credential: readLegacyCredential(source) })
    } else {
      db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(passwordHash, existing.owner_id)
    }
    const summary = migrationSummary(db, source)
    const filename = join(source, 'personal-workspace-login-' + randomUUID() + '.txt')
    await writeFile(filename, 'Email: ' + email + '\nTemporary password: ' + password + '\n', { flag: 'wx', mode: 0o600 })
    loginFile = filename
    db.exec('COMMIT')
    committed = true
    console.log(summary)
    console.log('Temporary sign-in details: ' + loginFile)
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
    if (!committed && loginFile) await rm(loginFile, { force: true })
  }
}

try { await main() }
catch (error) {
  console.error(error instanceof Error ? error.message : 'Migration failed.')
  process.exitCode = 1
}
