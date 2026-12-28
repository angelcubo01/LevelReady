import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMigrationBackup } from '../lib/migration-backup'

test('migration snapshot includes committed WAL and media but excludes credentials', async () => {
  const root = await mkdtemp(join(tmpdir(), 'b2-backup-'))
  const source = join(root, 'data'), target = join(root, 'snapshot')
  await mkdir(join(source, 'media'), { recursive: true })
  const db = new DatabaseSync(join(source, 'studio.sqlite'))
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE runs (id TEXT); INSERT INTO runs VALUES ('existing');")
    await writeFile(join(source, 'media', 'recording'), 'audio')
    await writeFile(join(source, 'api-key.dpapi'), 'private')
    await createMigrationBackup(source, target)
    const copy = new DatabaseSync(join(target, 'studio.sqlite'), { readOnly: true })
    try { assert.equal(copy.prepare('SELECT id FROM runs').get()?.id, 'existing') } finally { copy.close() }
    assert.equal(await readFile(join(target, 'media', 'recording'), 'utf8'), 'audio')
    await assert.rejects(readFile(join(target, 'api-key.dpapi')))
    await assert.rejects(createMigrationBackup(source, target))
    await assert.rejects(createMigrationBackup(source, join(source, 'nested')))
  } finally { db.close(); await rm(root, { recursive: true, force: true }) }
})
