import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { resolve } from 'node:path'
import { all, AppError, dataDir, fromJson, one, run, toJson, transaction } from './db'
import type { Media, Turn } from './exam'
import type { CueMedia } from './listening'
import { practiceContext } from './multiacademy/practice-context'

function mediaOwnership() {
  return practiceContext() ? ' AND id IN (SELECT media_id FROM personal_media WHERE user_id=practice_user() AND academy_id=practice_academy())' : ''
}

type MediaRow = { id: string; mime: string; owner: string | null; duration: number; segments: string }
import { demoVoice } from './demo'
import { demoExchangesFor, demoVoiceFor } from './demo/registry'
import { LEVEL_IDS } from './levels'
export { demoUnits, demoVoice } from './demo'

// Bundled partner clips have no database media row. Restore them on review
// without writing a copy of the same recording for each practice attempt.
const sampleReplies = new Map(LEVEL_IDS.flatMap(level => Object.entries(demoExchangesFor(level)).flatMap(([phase, replies]) =>
  replies.map((text, index) => [text, demoVoiceFor(level)['partner-' + phase + '-' + index]] as const))))

const folder = () => resolve(dataDir, 'media')
const pathFor = (id: string) => resolve(folder(), id)
const mimeTypes = ['audio/wav', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'image/webp', 'image/png', 'image/jpeg']

export async function saveMedia(file: Buffer, mime: string, duration: number, segments: number[] = [], owner?: string): Promise<CueMedia> {
  if (!mimeTypes.includes(mime)) throw new AppError(415, 'Unsupported file type.')
  const id = randomUUID()
  const path = pathFor(id)
  await mkdir(folder(), { recursive: true })
  await writeFile(path + '.partial', file, { flag: 'wx' })
  await rename(path + '.partial', path)
  try {
    if (owner && !one('SELECT 1 FROM attempts WHERE id = ?', owner)) throw new AppError(404, 'Attempt not found.')
    run('INSERT INTO media (id, mime, owner, duration, segments) VALUES (?, ?, ?, ?, ?)', id, mime, owner ?? null, duration, toJson(segments))
  } catch (error) {
    await unlink(path).catch(() => undefined)
    throw error
  }
  return { url: '/api/assets/' + id, duration, segments }
}

export async function getMedia(id: string) {
  const info = one<MediaRow>('SELECT * FROM media WHERE id = ?' + mediaOwnership(), id)
  if (!info) throw new AppError(404, 'File not found.')
  const file = await readFile(pathFor(info.id))
  return { info, file }
}

/** Looks up a recording without reading it, so a Range request streams only the bytes it needs. */
export async function openMedia(id: string) {
  const info = one<MediaRow>('SELECT * FROM media WHERE id = ?' + mediaOwnership(), id)
  if (!info) throw new AppError(404, 'File not found.')
  const path = pathFor(info.id)
  const size = await stat(path).then(item => item.size, () => { throw new AppError(404, 'File not found.') })
  return { info, size, stream: (start: number, end: number) => Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array> }
}

export async function removeAttemptMedia(attempt: string) {
  // A partial retake can share recordings with its previous report.
  const rows = transaction(() => {
    const candidates = all<{ id: string }>(`SELECT id FROM media WHERE owner = ? OR
      (owner IS NOT NULL AND id IN (SELECT media_id FROM turns WHERE attempt_id = ?))`, attempt, attempt)
    run('DELETE FROM turns WHERE attempt_id = ?', attempt)
    return candidates.filter(({ id }) =>
      run('DELETE FROM media WHERE id = ? AND NOT EXISTS (SELECT 1 FROM turns WHERE media_id = ?)', id, id).changes)
  })
  await Promise.all(rows.map(row => unlink(pathFor(row.id)).catch(() => undefined)))
}

/** Deletes recording files whose database rows were already removed. */
export async function unlinkMedia(ids: string[]) {
  await Promise.all(ids.filter(id => /^[a-f0-9-]{36}$/i.test(id)).map(id => unlink(pathFor(id)).catch(() => undefined)))
}

export async function dropMedia(url: string) {
  const id = url.split('/').at(-1)
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) return
  if (run('DELETE FROM media WHERE id=?' + mediaOwnership(), id).changes) await unlink(pathFor(id)).catch(() => undefined)
}

export function readTurns(attempt: string): Turn[] {
  return all<{ id: string; part: number; role: Turn['role']; at: number; text: string; media_id: string | null; duration: number | null }>(
    'SELECT * FROM turns WHERE attempt_id = ? ORDER BY at, rowid', attempt,
  ).map(row => ({
    id: row.id, part: row.part, role: row.role, at: row.at, text: row.text,
    media: row.media_id ? { url: '/api/assets/' + row.media_id, duration: row.duration ?? 0 }
      : row.role === 'partner' ? sampleReplies.get(row.text) : undefined,
  }))
}

export function insertTurn(attempt: string, turn: Turn) {
  return run('INSERT OR IGNORE INTO turns (id, attempt_id, part, role, at, text, media_id, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    turn.id, attempt, turn.part, turn.role, turn.at, turn.text, turn.media?.url.split('/').at(-1) ?? null, turn.media?.duration ?? null).changes > 0
}

export function segmentAt(media: Media, index: number) { return (media as CueMedia).segments?.[index] ?? 0 }

export function mediaRef(url: string): Media {
  const info = one<MediaRow>('SELECT * FROM media WHERE id = ?' + mediaOwnership(), url.split('/').at(-1) ?? '')
  if (!info) throw new AppError(404, 'Recording unavailable.')
  return { url, duration: info.duration, segments: fromJson<number[]>(info.segments) } as CueMedia
}
