import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { migrateMultiacademy } from '../lib/multiacademy/migrations'
import { AuthenticationService, hashPassword, verifyPassword } from '../lib/multiacademy/auth'

const schema = 'CREATE TABLE runs (id TEXT PRIMARY KEY); CREATE TABLE media (id TEXT PRIMARY KEY); CREATE TABLE usage (id TEXT PRIMARY KEY);'

test('authentication persists revocable sessions and checks live account state', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(schema)
    migrateMultiacademy(db)
    db.exec("INSERT INTO academies (id,name,code,contact_email,country,created_at) VALUES ('a','A','A','a@example.test','GB','now')")
    const hash = await hashPassword('a long test password')
    const secondHash = await hashPassword('a long test password')
    assert.notEqual(hash, secondHash)
    assert.equal(await verifyPassword('wrong', hash), false)
    const insert = db.prepare('INSERT INTO users (id,academy_id,email,first_name,last_name,role,password_hash,created_at) VALUES (?,?,?,?,?,?,?,?)')
    for (const [id, role, academy] of [['admin','SUPER_ADMIN',null],['academy','ACADEMY_ADMIN','a'],['teacher','TEACHER','a'],['student','STUDENT','a']] as const)
      insert.run(id, academy, `${id}@example.test`, id, 'Test', role, hash, 'now')
    let time = Date.now()
    const auth = new AuthenticationService(db, () => time)
    for (const role of ['admin','academy','teacher','student']) {
      const session = await auth.signIn(`${role}@example.test`, 'a long test password')
      assert.equal(auth.session(session.token)?.id, role)
      assert.notEqual(db.prepare('SELECT token_hash FROM sessions WHERE user_id=?').get(role)?.token_hash, session.token)
      auth.signOut(session.token)
      assert.equal(auth.session(session.token), null)
    }
    await assert.rejects(auth.signIn('missing@example.test', 'wrong'), /Invalid email or password/)
    await assert.rejects(auth.signIn('student@example.test', 'wrong'), /Invalid email or password/)
    const saved = await auth.signIn('student@example.test', 'a long test password', true)
    assert.equal(saved.expiresAt - time, 30 * 24 * 60 * 60 * 1000)
    db.exec("UPDATE academies SET active=0 WHERE id='a'")
    assert.equal(auth.session(saved.token), null)
    await assert.rejects(auth.signIn('student@example.test', 'a long test password'), /Invalid email or password/)
    db.exec("UPDATE academies SET active=1 WHERE id='a'; UPDATE users SET active=0 WHERE id='student'")
    assert.equal(auth.session(saved.token), null)
    db.exec("UPDATE users SET active=1 WHERE id='student'")
    assert.equal(auth.session(saved.token), null)
    const continued = await auth.changePassword('student', 'a long test password', 'a new test password')
    assert.equal(auth.session(saved.token), null, 'earlier sessions are revoked')
    assert.equal(auth.session(continued.token)?.id, 'student', 'the person who changed it stays signed in')
    const fresh = await auth.signIn('student@example.test', 'a new test password')
    time += 24 * 60 * 60 * 1000
    assert.equal(auth.session(fresh.token), null)
  } finally { db.close() }
})

test('many simultaneous password checks all finish and still reject wrong passwords', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(schema)
    migrateMultiacademy(db)
    const hash = await hashPassword('correct horse battery')
    const results = await Promise.all(Array.from({ length: 6 }, (_, index) => verifyPassword(index === 3 ? 'correct horse battery' : 'wrong password ' + index, hash)))
    assert.deepEqual(results, [false, false, false, true, false, false])
  } finally { db.close() }
})

test('failed logins are limited', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(schema)
    migrateMultiacademy(db)
    const auth = new AuthenticationService(db)
    for (let i = 0; i < 5; i++) await assert.rejects(auth.signIn('nobody@example.test', 'invalid'), /Invalid email or password/)
    await assert.rejects(auth.signIn('nobody@example.test', 'invalid'), /Too many/)
  } finally { db.close() }
})
