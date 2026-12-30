import { randomUUID } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { all, AppError, assignMaterialNumbers, dataDir, now, one, run, transaction } from '../db'
import { unitsFor, type Paper, type Scope } from '../exam'
import type { Level } from '../levels'
import { unlinkMedia } from '../media'
import { withPractice, type PracticeContext } from './practice-context'

/**
 * The shared library holds a permanent copy of every finished AI exam and exercise, from every academy.
 * Every teacher on the platform can use it. It stores the material only: never who made it, which
 * academy they belong to or what they typed when they asked for it. A copy has its own recordings and
 * images, so deleting the original exam or its author leaves the library unchanged.
 */

type Asset = { id: string; mime: string; duration: number; segments: string }
export type LibraryRow = { id: string; number: number; level: Level; scope: string; created_at: string }

const mediaFolder = () => resolve(dataDir, 'media')
const assetPattern = /\/api\/assets\/([\da-f-]{36})/gi
const assetIds = (contents: string[]) => [...new Set(contents.flatMap(content => [...content.matchAll(assetPattern)].map(match => match[1])))]
const rewrite = (content: string, copies: Map<string, string>) => content.replace(assetPattern, (_, id: string) => '/api/assets/' + copies.get(id)!)

export const libraryEnabled = () => Boolean(one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='library_exams'"))
  && Boolean(one('SELECT 1 FROM live_workspace WHERE singleton=1'))

/** What the material is. The optional focus is free text a person typed, so it is never shared. */
export function libraryScope(scope: Scope): Scope {
  if (scope.mode === 'exam') return { mode: 'exam' }
  if (scope.mode === 'paper' || !scope.part) return { mode: 'paper', paper: scope.paper }
  return { mode: 'exercise', paper: scope.paper, part: scope.part }
}

/** Finished AI material that is an original: not a retake, not a copy sent to a student, not a copy from the library. */
const capturable = `FROM runs r WHERE r.source='ai'
  AND NOT EXISTS (SELECT 1 FROM sent_exams s WHERE s.run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM material_links m WHERE m.run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM library_copies c WHERE c.run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM library_exams l WHERE l.origin_run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM library_skipped k WHERE k.run_id=r.id)
  AND EXISTS (SELECT 1 FROM units x WHERE x.run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM units x WHERE x.run_id=r.id AND (x.state<>'ready' OR x.content IS NULL))`

async function copyFiles(copies: Map<string, string>) {
  if (!copies.size) return
  await mkdir(mediaFolder(), { recursive: true })
  for (const [from, to] of copies) await copyFile(resolve(mediaFolder(), from), resolve(mediaFolder(), to))
}

const runtime = globalThis as typeof globalThis & { b2LibraryCaptures?: Map<string, Promise<void>> }
const captures = () => runtime.b2LibraryCaptures ??= new Map()

/** Adds a finished exam to the library. Safe to call more than once: each exam enters the library once. */
export function captureRun(runId: string): Promise<void> {
  const pending = captures().get(runId)
  if (pending) return pending
  const job = capture(runId).finally(() => captures().delete(runId))
  captures().set(runId, job)
  return job
}

async function capture(runId: string) {
  if (!libraryEnabled()) return
  const origin = one<{ level: Level; scope: string; created_at: string }>('SELECT r.level,r.scope,r.created_at ' + capturable + ' AND r.id=?', runId)
  if (!origin) return
  const scope = JSON.parse(origin.scope) as Scope
  const units = all<{ paper: Paper; part: number; content: string }>('SELECT paper,part,content FROM units WHERE run_id=? ORDER BY rowid', runId)
  const expected = unitsFor(scope, origin.level)
  const complete = units.length === expected.length && expected.every(item => units.some(unit => unit.paper === item.paper && unit.part === item.part))
  const files = assetIds(units.map(unit => unit.content))
  const assets = files.map(id => one<Asset>('SELECT id,mime,duration,segments FROM media WHERE id=?', id))
  const skip = () => run('INSERT OR IGNORE INTO library_skipped (run_id) VALUES (?)', runId)
  if (!complete || assets.some(asset => !asset)) { skip(); return }
  const copies = new Map(files.map(id => [id, randomUUID()]))
  try { await copyFiles(copies) } catch {
    await unlinkMedia([...copies.values()])
    skip()
    return
  }
  try {
    const saved = transaction(() => {
      // The exam may have been deleted, or added by another request, while its files were copied.
      if (!one('SELECT 1 ' + capturable + ' AND r.id=?', runId)) return false
      const id = randomUUID()
      const number = one<{ next: number }>('SELECT COALESCE(MAX(number),0)+1 AS next FROM library_exams')!.next
      run('INSERT INTO library_exams (id,number,level,scope,origin_run_id,created_at) VALUES (?,?,?,?,?,?)',
        id, number, origin.level, JSON.stringify(libraryScope(scope)), runId, origin.created_at)
      for (const asset of assets as Asset[]) run('INSERT INTO library_assets (id,mime,duration,segments) VALUES (?,?,?,?)', copies.get(asset.id)!, asset.mime, asset.duration, asset.segments)
      for (const unit of units) run('INSERT INTO library_units (library_id,paper,part,content) VALUES (?,?,?,?)', id, unit.paper, unit.part, rewrite(unit.content, copies))
      return true
    })
    if (!saved) await unlinkMedia([...copies.values()])
  } catch (error) {
    await unlinkMedia([...copies.values()])
    throw error
  }
}

/** Adds finished exams the library does not have yet, including those made before the library existed. */
export async function syncLibrary() {
  if (!libraryEnabled()) return
  for (const { id } of all<{ id: string }>('SELECT r.id ' + capturable + ' ORDER BY r.created_at, r.rowid LIMIT 200')) {
    await captureRun(id).catch(error => console.error('[B2] Library capture failed', error instanceof Error ? error.message : 'unknown'))
  }
}

export function libraryItem(id: string) {
  const item = one<LibraryRow>('SELECT id,number,level,scope,created_at FROM library_exams WHERE id=?', id)
  if (!item) throw new AppError(404, 'Library material not found.')
  return item
}

/** The parts of a library item that a scope selects. Fails if the item does not contain all of them. */
export function libraryUnits(item: LibraryRow, scope: Scope) {
  const target = unitsFor(scope, item.level)
  if (!target.length) throw new AppError(400, 'Select a part available at this exam level.')
  return target.map(({ paper, part }) => {
    const unit = one<{ paper: Paper; part: number; content: string }>('SELECT paper,part,content FROM library_units WHERE library_id=? AND paper=? AND part=?', item.id, paper, part)
    if (!unit) throw new AppError(409, 'This material does not include the selected part.')
    return unit
  })
}

/**
 * Puts a copy of library material in one person's own library, with its own recordings and images.
 * `inside` runs in the same transaction, after the exam is created, and can still cancel it.
 */
export async function materialize(libraryId: string, scope: Scope, owner: PracticeContext, accessId?: string, inside?: (runId: string) => void) {
  const item = libraryItem(libraryId)
  const units = libraryUnits(item, scope)
  const assets = assetIds(units.map(unit => unit.content)).map(id => {
    const asset = one<Asset>('SELECT id,mime,duration,segments FROM library_assets WHERE id=?', id)
    if (!asset) throw new AppError(409, 'A recording or image for this material is unavailable.')
    return asset
  })
  const copies = new Map(assets.map(asset => [asset.id, randomUUID()]))
  const runId = randomUUID()
  try {
    await copyFiles(copies).catch(() => { throw new AppError(409, 'A recording or image for this material could not be copied.') })
    transaction(() => withPractice(owner, () => {
      for (const asset of assets) run('INSERT INTO media (id,mime,owner,duration,segments) VALUES (?,?,NULL,?,?)', copies.get(asset.id)!, asset.mime, asset.duration, asset.segments)
      run("INSERT INTO runs (id,source,scope,created_at,level) VALUES (?,'ai',?,?,?)", runId, JSON.stringify(libraryScope(scope)), now(), item.level)
      for (const unit of units) run("INSERT INTO units (run_id,paper,part,state,content) VALUES (?,?,?,'ready',?)", runId, unit.paper, unit.part, rewrite(unit.content, copies))
      inside?.(runId)
      run('INSERT INTO library_copies (run_id,library_id,access_id,user_id) VALUES (?,?,?,?)', runId, item.id, accessId ?? null, owner.userId)
      assignMaterialNumbers()
    }))
  } catch (error) {
    await unlinkMedia([...copies.values()])
    throw error
  }
  return runId
}
