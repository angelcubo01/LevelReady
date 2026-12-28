import { createHash, randomBytes, scrypt as nodeScrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { DEFAULT_LEVEL, isLevel, type Level } from '../levels'

const options = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }
const hour = 60 * 60 * 1000
const attemptWindow = 15 * 60 * 1000
const maximumAttempts = 5
const dummyHash = `scrypt$${'00'.repeat(16)}$${'00'.repeat(32)}`
export class AuthenticationError extends Error {
  constructor(message: string, public readonly status = 400) { super(message) }
}

// Each derivation allocates about 128 MB. Bound how many run at once so a burst of sign-in
// attempts cannot exhaust memory. The waiting queue is handed the slot directly on release.
const derivationSlots = 2
let running = 0
const waiting: Array<() => void> = []
async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (running >= derivationSlots) await new Promise<void>(resolve => waiting.push(resolve))
  else running++
  try { return await task() }
  finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return limited(() => new Promise((resolve, reject) => nodeScrypt(password, salt, 32, options, (error, key) => error ? reject(error) : resolve(key))))
}

export async function hashPassword(password: string) {
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 1024) throw new AuthenticationError('Password must contain at least 8 characters and at most 1024 bytes.')
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${(await derive(password, salt)).toString('hex')}`
}

export async function verifyPassword(password: string, encoded: string) {
  const fields = encoded.split('$')
  const valid = fields.length === 3 && fields[0] === 'scrypt' && /^[a-f0-9]{32}$/.test(fields[1]) && /^[a-f0-9]{64}$/.test(fields[2])
  const [, salt, digest] = valid ? fields : dummyHash.split('$')
  const candidate = await derive(password, Buffer.from(salt, 'hex'))
  return valid && timingSafeEqual(candidate, Buffer.from(digest, 'hex'))
}

const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex')
export type Role = 'SUPER_ADMIN' | 'ACADEMY_ADMIN' | 'TEACHER' | 'STUDENT'
export type Identity = { id: string; email: string; firstName: string; lastName: string; role: Role; academyId: string | null; mustChangePassword: boolean; level: Level }
type UserRow = { level?: string | null; id: string; email: string; first_name: string; last_name: string; role: Role; academy_id: string | null; password_hash: string; active: number; academy_active: number | null; must_change_password: number }
const identity = (user: UserRow): Identity => ({ id: user.id, email: user.email, firstName: user.first_name, lastName: user.last_name, role: user.role, academyId: user.academy_id, mustChangePassword: Boolean(user.must_change_password), level: isLevel(user.level) ? user.level : DEFAULT_LEVEL })

/** Local authentication primitive. Routes still need to enforce authorization separately. */
export class AuthenticationService {
  constructor(private readonly db: DatabaseSync, private readonly clock: () => number = Date.now) {}

  async signIn(email: string, password: string, remember = false, allowedUserId?: string) {
    const normalized = email.trim().toLowerCase()
    if (normalized.length > 254 || Buffer.byteLength(password, 'utf8') > 1024) throw new AuthenticationError('Invalid email or password.', 401)
    const time = this.clock()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('DELETE FROM login_attempts WHERE at <= ?').run(time - attemptWindow)
      const count = this.db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE email = ?').get(normalized) as { n: number }
      if (count.n >= maximumAttempts) throw new AuthenticationError('Too many sign-in attempts. Try again later.', 429)
      this.db.prepare('INSERT INTO login_attempts (email, at) VALUES (?, ?)').run(normalized, time)
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
    const user = this.db.prepare(`SELECT u.*, a.active AS academy_active FROM users u
      LEFT JOIN academies a ON a.id=u.academy_id WHERE u.email=? AND (? IS NULL OR u.id=?)`)
      .get(normalized, allowedUserId ?? null, allowedUserId ?? null) as UserRow | undefined
    const match = await verifyPassword(password, user?.password_hash ?? dummyHash)
    if (!user || !match || !user.active || (user.academy_id !== null && !user.academy_active)) throw new AuthenticationError('Invalid email or password.', 401)
    const token = randomBytes(32).toString('base64url')
    const expiresAt = time + (remember ? 30 * 24 : 24) * hour
    this.db.exec('BEGIN IMMEDIATE')
    try {
      // Recheck account state and password after the asynchronous password derivation.
      const current = this.db.prepare(`SELECT u.password_hash, u.active, a.active AS academy_active FROM users u
        LEFT JOIN academies a ON a.id=u.academy_id WHERE u.id=?`).get(user.id) as { password_hash: string; active: number; academy_active: number | null } | undefined
      if (!current || current.password_hash !== user.password_hash || !current.active || (user.academy_id !== null && !current.academy_active)) throw new AuthenticationError('Invalid email or password.', 401)
      this.db.prepare('INSERT INTO sessions (token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(tokenDigest(token), user.id, time, expiresAt)
      this.db.prepare('UPDATE users SET last_login_at=? WHERE id=?').run(new Date(time).toISOString(), user.id)
      this.db.prepare('DELETE FROM login_attempts WHERE email=?').run(normalized)
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
    return { token, expiresAt, user: identity(user) }
  }

  session(token: string): Identity | null {
    if (!/^[\w-]{43}$/.test(token)) return null
    const row = this.db.prepare(`SELECT u.*, a.active AS academy_active FROM sessions s JOIN users u ON u.id=s.user_id
      LEFT JOIN academies a ON a.id=u.academy_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1
      AND (u.academy_id IS NULL OR a.active=1)`).get(tokenDigest(token), this.clock()) as UserRow | undefined
    return row ? identity(row) : null
  }

  signOut(token: string) { this.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenDigest(token)) }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (Buffer.byteLength(currentPassword, 'utf8') > 1024) throw new AuthenticationError('Current password is incorrect.')
    const user = this.db.prepare('SELECT password_hash FROM users WHERE id=? AND active=1').get(userId) as { password_hash: string } | undefined
    if (!user || !await verifyPassword(currentPassword, user.password_hash)) throw new AuthenticationError('Current password is incorrect.')
    const hash = await hashPassword(newPassword)
    // Every earlier session is revoked, but the person who just proved they know the password
    // continues in a fresh one instead of having to sign in again.
    const token = randomBytes(32).toString('base64url')
    const time = this.clock()
    const expiresAt = time + 24 * hour
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = this.db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=? AND password_hash=? AND active=1').run(hash, userId, user.password_hash)
      if (!result.changes) throw new AuthenticationError('Password could not be changed.', 409)
      this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId)
      this.db.prepare('INSERT INTO sessions (token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(tokenDigest(token), userId, time, expiresAt)
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
    return { token, expiresAt }
  }
}
