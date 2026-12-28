import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { AppError, dataDir } from './db'
import { mkdir } from 'node:fs/promises'

// v1: magic, salt, nonce, manifest byte length, encrypted manifest + media, GCM tag.
// The header is authenticated too. Never parse the manifest before verifying the tag.
const magic = Buffer.from('B2READY1')
const headerSize = 40
const tagSize = 16
const maxManifest = 64 * 1024 * 1024
const maxMedia = 16 * 1024 ** 3
const invalid = () => new AppError(400, 'Wrong password or damaged LevelReady file. Nothing was imported.')
const tooLarge = () => new AppError(413, 'Transfer too large. Export individual exams separately.')
export const passwordType = z.string().min(12).max(256).refine(value => value.trim().length >= 12)
const optionsType = z.object({ password: passwordType, settings: z.boolean(), key: z.boolean() })
export type ImportOptions = z.infer<typeof optionsType>

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((accept, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 ** 2 },
      (error, key) => error ? reject(error) : accept(key))
  })
}

export async function encryptFile(password: string, manifest: unknown, files: { path: string; size: number }[]) {
  const meta = Buffer.from(JSON.stringify(manifest))
  const bytes = files.reduce((sum, item) => sum + item.size, 0)
  if (meta.length > maxManifest || bytes > maxMedia) throw tooLarge()
  const header = Buffer.concat([magic, randomBytes(16), randomBytes(12), Buffer.alloc(4)])
  header.writeUInt32BE(meta.length, 36)
  const key = await derive(password, header.subarray(8, 24))
  const cipher = createCipheriv('aes-256-gcm', key, header.subarray(24, 36))
  key.fill(0)
  cipher.setAAD(header)
  async function* output() {
    yield header
    yield cipher.update(meta)
    meta.fill(0)
    for (const file of files) {
      let size = 0
      for await (const chunk of createReadStream(file.path)) {
        size += chunk.length
        yield cipher.update(chunk)
      }
      if (size !== file.size) throw new Error('A media file changed during export.')
    }
    cipher.final()
    yield cipher.getAuthTag()
  }
  return new Response(Readable.toWeb(Readable.from(output(), { objectMode: false })) as ReadableStream<Uint8Array>, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="LevelReady-' + new Date().toISOString().slice(0, 10) + '.levelready"',
      'Content-Length': String(header.length + meta.length + bytes + tagSize),
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    },
  })
}

// Import uses a small JSON options line followed by the raw file. Passwords never
// appear in URLs or filenames. Only media bytes are staged, under a private random path.
export async function decryptFile<T>(request: Request,
  restore: (meta: unknown, path: string, size: number, options: ImportOptions) => Promise<T>) {
  if (!request.body || request.headers.get('content-type') !== 'application/octet-stream') throw invalid()
  const reader = request.body.getReader()
  let buffer: Buffer = Buffer.alloc(0)
  async function more() {
    const chunk = await reader.read()
    if (chunk.done) throw invalid()
    buffer = Buffer.concat([buffer, chunk.value])
  }
  while (buffer.indexOf(10) < 0 && buffer.length <= 4096) await more()
  const delimiter = buffer.indexOf(10)
  if (delimiter < 0 || delimiter > 4096) throw invalid()
  const options = optionsType.parse(JSON.parse(buffer.toString('utf8', 0, delimiter)))
  buffer = buffer.subarray(delimiter + 1)
  while (buffer.length < headerSize) await more()
  const header = buffer.subarray(0, headerSize)
  if (!header.subarray(0, magic.length).equals(magic)) throw new AppError(400, 'Choose a supported .levelready or .b2ready file.')
  const length = header.readUInt32BE(36)
  if (length > maxManifest) throw tooLarge()
  const key = await derive(options.password, header.subarray(8, 24))
  const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(24, 36), { authTagLength: tagSize })
  key.fill(0)
  cipher.setAAD(header)
  buffer = buffer.subarray(headerSize)
  let written = 0, size = 0
  const meta = Buffer.alloc(length)
  async function* media() {
    while (true) {
      if (buffer.length > tagSize) {
        const part = cipher.update(buffer.subarray(0, -tagSize))
        buffer = buffer.subarray(-tagSize)
        const count = Math.min(length - written, part.length)
        if (count) { part.copy(meta, written, 0, count); written += count }
        size += part.length - count
        if (size > maxMedia) throw tooLarge()
        if (part.length > count) yield part.subarray(count)
      }
      const chunk = await reader.read()
      if (chunk.done) break
      buffer = Buffer.concat([buffer, chunk.value])
    }
    if (buffer.length !== tagSize || written !== length) throw invalid()
    try { cipher.setAuthTag(buffer); cipher.final() }
    catch { throw invalid() }
  }
  await mkdir(dataDir, { recursive: true, mode: 0o700 })
  const folder = await mkdtemp(join(dataDir, '.import-'))
  const path = join(folder, 'media')
  try {
    await pipeline(media(), createWriteStream(path, { mode: 0o600, flags: 'wx' }))
    const parsed: unknown = JSON.parse(meta.toString('utf8'))
    return await restore(parsed, path, size, options)
  } finally {
    meta.fill(0)
    await rm(folder, { recursive: true, force: true })
  }
}
