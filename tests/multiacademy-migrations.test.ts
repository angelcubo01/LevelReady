import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { migrateMultiacademy } from '../lib/multiacademy/migrations'

const schema = 'CREATE TABLE runs (id TEXT PRIMARY KEY); CREATE TABLE media (id TEXT PRIMARY KEY); CREATE TABLE usage (id TEXT PRIMARY KEY);'

test('multiacademy migration is idempotent and preserves legacy data', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(schema + " INSERT INTO runs VALUES ('existing'); PRAGMA user_version = 3")
    migrateMultiacademy(db)
    migrateMultiacademy(db)
    assert.equal(db.prepare('SELECT id FROM runs').get()?.id, 'existing')
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM multiacademy_migrations').get()?.n, 10)
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 3)
  } finally { db.close() }
})

test('group membership cannot cross academy boundaries or include administrators', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(schema)
    migrateMultiacademy(db)
    db.exec(`
      INSERT INTO academies (id,name,code,contact_email,country,created_at) VALUES
        ('a','A','A','a@example.test','GB','now'),('b','B','B','b@example.test','GB','now');
      INSERT INTO users (id,academy_id,email,first_name,last_name,role,password_hash,created_at) VALUES
        ('student','a','s@example.test','S','S','STUDENT','hash','now'),
        ('other','b','o@example.test','O','O','STUDENT','hash','now'),
        ('admin','a','a@example.test','A','A','ACADEMY_ADMIN','hash','now');
      INSERT INTO academy_groups (id,academy_id,name) VALUES ('g','a','Group');
      INSERT INTO group_members VALUES ('a','g','student');
    `)
    assert.throws(() => db.exec("INSERT INTO group_members VALUES ('a','g','other')"))
    assert.throws(() => db.exec("INSERT INTO group_members VALUES ('a','g','admin')"))
    assert.throws(() => db.exec("INSERT INTO group_members VALUES ('b','g','other')"))
    assert.throws(() => db.exec("UPDATE group_members SET user_id='admin' WHERE user_id='student'"))
    assert.throws(() => db.exec("UPDATE users SET role='ACADEMY_ADMIN' WHERE id='student'"))
  } finally { db.close() }
})

test('migration errors roll back the entire schema change', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE runs (id TEXT PRIMARY KEY); CREATE TABLE api_credentials (existing TEXT)')
    assert.throws(() => migrateMultiacademy(db))
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='academies'").get()?.n, 0)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='api_credentials'").get()?.n, 1)
  } finally { db.close() }
})
