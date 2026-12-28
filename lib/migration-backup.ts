import { backup, DatabaseSync } from 'node:sqlite'
import { cp, lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'

export async function legacyDatabasePath(sourceDir: string) {
  const legacy = resolve(sourceDir, 'studio.sqlite')
  const modern = resolve(sourceDir, 'b2ready.sqlite')
  async function regularFile(path: string) {
    try { return (await lstat(path)).isFile() } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }
  const dbPath = await regularFile(legacy) ? legacy : await regularFile(modern) ? modern : null
  if (!dbPath) throw new Error('No LevelReady database found.')
  return dbPath
}

/** Run offline to keep SQLite and separately stored media consistent. */
export async function createMigrationBackup(sourceDir: string, destination: string) {
  const source = resolve(sourceDir)
  const target = resolve(destination)
  const rel = relative(source, target)
  if (!rel || (!(rel === '..' || rel.startsWith('..' + sep)) && !isAbsolute(rel))) throw new Error('Backup destination must be outside the data directory.')
  const dbPath = await legacyDatabasePath(source)
  await mkdir(target, { recursive: false, mode: 0o700 })
  try {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      await backup(db, join(target, basename(dbPath)))
    } finally { db.close() }
    const snapshot = new DatabaseSync(join(target, basename(dbPath)))
    try {
      snapshot.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON;')
      if (snapshot.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='api_credentials'").get()) {
        snapshot.exec('BEGIN; UPDATE academy_settings SET credential_id=NULL; DELETE FROM api_credentials; DELETE FROM sessions; COMMIT; VACUUM;')
      }
      if (snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('The SQLite snapshot failed its integrity check.')
    } finally { snapshot.close() }
    const media = join(source, 'media')
    const copyMedia = async (directory: string) => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name)
        if (entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile())) throw new Error('Unsupported entry in media directory.')
        if (entry.isDirectory()) await copyMedia(path)
      }
    }
    const info = await lstat(media).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    })
    if (info) {
      if (!info.isDirectory()) throw new Error('Media path must be a directory.')
      await copyMedia(media)
      await cp(media, join(target, 'media'), { recursive: true, errorOnExist: true, force: false })
    }
    await writeFile(join(target, 'manifest.json'), JSON.stringify({ format: 1, createdAt: new Date().toISOString(), database: basename(dbPath), credentialsIncluded: false }, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  } catch (error) {
    await rm(target, { recursive: true, force: true })
    throw error
  }
}
