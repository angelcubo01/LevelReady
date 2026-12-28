import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { AuthenticationService, hashPassword } from '../lib/multiacademy/auth'
import { createMigrationBackup } from '../lib/migration-backup'

test('legacy migration preserves WAL records and files and locks the library to its owner', async () => {
  const root = mkdtempSync(join(tmpdir(), 'b2-legacy-'))
  const source = join(root, 'data')
  mkdirSync(join(source, 'media'), { recursive: true })
  process.env.B2_DATA_DIR = source
  process.env.OPENAI_API_KEY = 'sk-fake-global-credential'
  const writer = new DatabaseSync(join(source, 'studio.sqlite'))
  const { database, run } = await import('../lib/db')
  const { migrateLegacyData, migrationSummary } = await import('../lib/multiacademy/legacy-migration')
  const { personalOwnerId } = await import('../lib/multiacademy/workspace')
  const { GET, POST } = await import('../app/api/[...route]/route')
  const { apiKey } = await import('../lib/credentials')
  const db = database()
  try {
    const exam = randomUUID(), attempt = randomUUID(), media = randomUUID(), event = randomUUID()
    const timestamp = new Date().toISOString()
    const report = '{"skills":[],"sample":true}'
    writer.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
    writer.prepare('INSERT INTO runs (id,source,scope,created_at) VALUES (?, ?, ?, ?)').run(exam, 'demo', '{"mode":"exam"}', timestamp)
    writer.prepare("INSERT INTO attempts (id,run_id,paper,state,started_at,answers,marked,report) VALUES (?,?,'writing','graded',100,'{}','[]',?)")
      .run(attempt, exam, report)
    writer.prepare("INSERT INTO media VALUES (?,'audio/webm',?,4,'[]')").run(media, attempt)
    writer.prepare("INSERT INTO usage VALUES (?,'2026-12','writing',1250,'metered',?)").run(event, timestamp)
    writer.exec("INSERT INTO settings VALUES ('budget','12.50'); COMMIT")
    writeFileSync(join(source, 'media', media), 'original recording')
    const snapshot = join(root, 'before')
    db.exec('BEGIN IMMEDIATE')
    await createMigrationBackup(source, snapshot)
    const restored = new DatabaseSync(join(snapshot, 'studio.sqlite'), { readOnly: true })
    try { assert.equal(restored.prepare('SELECT report FROM attempts WHERE id=?').get(attempt)?.report, report) }
    finally { restored.close() }
    assert.equal(readFileSync(join(snapshot, 'media', media), 'utf8'), 'original recording')
    const email = 'owner@example.test'
    const password = 'temporary exam password'
    const options = { email, passwordHash: await hashPassword(password) }
    assert.equal(migrateLegacyData(db, options), true)
    db.exec('COMMIT')
    assert.equal(migrateLegacyData(db, options), false)
    assert.deepEqual({ ...migrationSummary(db, source) }, {
      runs: 1, attempts: 1, results: 1, media: 1, usage: 1, credential: 0, missingMedia: 0, ownerEmail: email,
    })
    assert.equal(db.prepare('SELECT monthly_budget_micros FROM academies').get()?.monthly_budget_micros, 12_500_000)
    assert.equal(apiKey(), '')
    assert.equal(db.prepare('SELECT report FROM attempts WHERE id=?').get(attempt)?.report, report)
    assert.equal(db.prepare('SELECT user_id FROM run_ownership WHERE run_id=?').get(exam)?.user_id, personalOwnerId)
    const inserted = randomUUID()
    run('INSERT INTO runs (id,source,scope,created_at) VALUES (?, ?, ?, ?)', inserted, 'demo', '{"mode":"exam"}', timestamp)
    assert.equal(db.prepare('SELECT user_id FROM run_ownership WHERE run_id=?').get(inserted)?.user_id, personalOwnerId)
    run('DELETE FROM runs WHERE id=?', inserted)
    assert.equal(db.prepare('SELECT user_id FROM run_ownership WHERE run_id=?').get(inserted), undefined)

    const url = 'http://127.0.0.1:3000'
    function context(...route: string[]) { return { params: Promise.resolve({ route }) } }
    function get(route: string[], cookie?: string) {
      return GET(new NextRequest(url + '/api/' + route.join('/'), { headers: { host: '127.0.0.1:3000', ...(cookie ? { cookie } : {}) } }), context(...route))
    }
    function post(action: string, data: object, cookie?: string, origin = url) {
      const route = ['workspace-session', action]
      return POST(new NextRequest(url + '/api/' + route.join('/'), {
        method: 'POST', headers: { host: '127.0.0.1:3000', origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(data),
      }), context(...route))
    }
    assert.deepEqual(await (await get(['status'])).json(), { app: 'LevelReady' })
    assert.equal((await get(['runs'])).status, 401)
    assert.equal((await get(['assets', media])).status, 401)
    const signIn = { email, password, remember: false }
    assert.equal((await post('sign-in', signIn, undefined, 'http://localhost:3000')).status, 403)
    const login = await post('sign-in', signIn)
    assert.equal(login.status, 200)
    const signedCookie = login.headers.get('set-cookie')!
    assert.match(signedCookie, /HttpOnly/i)
    assert.match(signedCookie, /SameSite=strict/i)
    const cookie = signedCookie.split(';')[0]
    assert.equal((await get(['runs'], cookie)).status, 403)
    const newPassword = 'new private exam password'
    const changed = await post('change-password', { currentPassword: password, newPassword }, cookie)
    assert.equal(changed.status, 200)
    assert.equal((await get(['runs'], cookie)).status, 401, 'the temporary session is revoked')
    // The same response signs the user in again, so no second login is needed.
    const continuedCookie = changed.headers.get('set-cookie')!.split(';')[0]
    assert.notEqual(continuedCookie, cookie)
    assert.equal((await get(['runs'], continuedCookie)).status, 200)
    const finalLogin = await post('sign-in', { ...signIn, password: newPassword })
    const finalCookie = finalLogin.headers.get('set-cookie')!.split(';')[0]
    const asset = await get(['assets', media], finalCookie)
    assert.equal(asset.status, 200)
    assert.equal(await asset.text(), 'original recording')
    assert.equal((await get(['models'], finalCookie)).status, 403)
    assert.equal((await get(['runs'], finalCookie)).status, 200)

    run("INSERT INTO academies (id,name,code,contact_email,country,created_at) VALUES ('other','Other','OTHER','other@example.test','GB',?)", timestamp)
    run("INSERT INTO users (id,academy_id,email,first_name,last_name,role,password_hash,created_at) VALUES ('other','other','other@example.test','Test','Student','STUDENT',?,?)", options.passwordHash, timestamp)
    const outsider = await new AuthenticationService(db).signIn('other@example.test', password)
    const otherCookie = 'b2ready-workspace-session=' + outsider.token
    assert.equal((await get(['assets', media], otherCookie)).status, 403)
    assert.equal((await post('sign-in', { ...signIn, email: 'other@example.test' })).status, 401)
    run("INSERT INTO api_credentials (id,encrypted_value,last_four,updated_at) VALUES ('fake',CAST('encrypted-fixture' AS BLOB),'fake',?)", timestamp)
    run("UPDATE academy_settings SET credential_id='fake'")
    const sanitized = join(root, 'sanitized')
    await createMigrationBackup(source, sanitized)
    assert.equal(readFileSync(join(sanitized, 'studio.sqlite')).includes(Buffer.from('encrypted-fixture')), false)
    const sanitizedDb = new DatabaseSync(join(sanitized, 'studio.sqlite'), { readOnly: true })
    try {
      assert.equal(sanitizedDb.prepare("SELECT COUNT(*) AS n FROM sessions").get()?.n, 0)
      assert.equal(sanitizedDb.prepare("SELECT COUNT(*) AS n FROM attempts").get()?.n, 1)
    } finally { sanitizedDb.close() }
  } finally {
    writer.close()
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
