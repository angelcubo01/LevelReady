import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { all, AppError, now, one, run, transaction } from '../db'
import { unlinkMedia } from '../media'
import { cancelGeneration, ensureStarterDemo } from '../runs'
import { closeWorkspaceVoice } from '../voice'
import { DEFAULT_LEVEL, LEVEL_IDS } from '../levels'
import { hashPassword, type Identity, type Role } from './auth'
import { removeUserData } from './delete-user'
import { personalAcademyId } from './workspace'
import { withPractice } from './practice-context'
import { sendAccessEmail } from './access-email'
import { studentLanguage } from './student-language'

type Account = { id: string; first_name: string; last_name: string; email: string; role: Role; active: number; academy_id: string | null; academy_name: string | null; must_change_password: number; last_login_at: string | null; ai_blocked: number; parts_only: number; level: string; ai_budget_micros: number | null }
const person = z.object({
  firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80),
  email: z.email().max(254).transform(value => value.toLowerCase()),
})
const id = z.string().min(1).max(100)
const changes = z.discriminatedUnion('action', [
  person.extend({ action: z.literal('create'), academyId: id.optional(), role: z.enum(['ACADEMY_ADMIN', 'TEACHER', 'STUDENT']), level: z.enum(LEVEL_IDS).optional() }).strict(),
  z.object({ action: z.literal('level'), userId: id, level: z.enum(LEVEL_IDS) }),
  person.extend({ action: z.literal('edit'), userId: id }),
  z.object({ action: z.literal('status'), userId: id, active: z.boolean() }),
  z.object({ action: z.literal('reset'), userId: id }).strict(),
  z.object({ action: z.literal('delete'), userId: id }),
  z.object({ action: z.literal('ai'), userId: id, blocked: z.boolean() }),
  z.object({ action: z.literal('ai-budget'), userId: id, monthlyBudgetCents: z.int().min(0).max(100_000_000).nullable() }),
  z.object({ action: z.literal('parts-only'), userId: id, partsOnly: z.boolean() }),
])

export function requireManager(user: Identity) {
  if (user.role !== 'SUPER_ADMIN' && user.role !== 'ACADEMY_ADMIN') throw new AppError(403, 'Only administrators can manage accounts.')
  const active = one(`SELECT 1 FROM users u LEFT JOIN academies a ON a.id=u.academy_id
    WHERE u.id=? AND u.active=1 AND u.role=? AND (u.academy_id IS NULL OR a.active=1)`, user.id, user.role)
  if (!active) throw new AppError(403, 'This account cannot manage users.')
}

const selectAccount = `SELECT u.id,u.first_name,u.last_name,u.email,u.role,u.active,u.academy_id,u.must_change_password,u.last_login_at,u.ai_blocked,u.parts_only,u.level,
  a.name AS academy_name,b.month_limit_micros AS ai_budget_micros FROM users u LEFT JOIN academies a ON a.id=u.academy_id
  LEFT JOIN budget_limits b ON b.academy_id=u.academy_id AND b.user_id=u.id`

export function academyAccounts(user: Identity) {
  requireManager(user)
  const platform = user.role === 'SUPER_ADMIN'
  const academies = all<{ id: string; name: string; active: number }>('SELECT id,name,active FROM academies WHERE ?=1 OR id=? ORDER BY name', Number(platform), user.academyId)
  const accounts = all<Account>(selectAccount + ' WHERE ?=1 OR u.academy_id=? ORDER BY a.name,u.last_name,u.first_name', Number(platform), user.academyId)
  return { academies: academies.map(row => ({ ...row })), accounts: accounts.map(row => ({ ...row })) }
}

export async function changeAccount(user: Identity, raw: unknown) {
  requireManager(user)
  const change = changes.parse(raw)
  const platform = user.role === 'SUPER_ADMIN'
  const temporaryPassword = change.action === 'create' || change.action === 'reset' ? randomBytes(18).toString('base64url') : null
  const hash = temporaryPassword ? await hashPassword(temporaryPassword) : null
  const outcome = transaction(() => {
    requireManager(user)
    if (change.action === 'create') {
      const academyId = platform ? change.academyId : user.academyId
      if (!academyId || !one('SELECT 1 FROM academies WHERE id=? AND active=1', academyId)) throw new AppError(404, 'Active academy not found.')
      if (!platform && change.role === 'ACADEMY_ADMIN') throw new AppError(403, 'Only the platform administrator can appoint academy administrators.')
      if (academyId === 'personal-workspace') throw new AppError(403, 'Personal Workspace is reserved for its owner.')
      if (one('SELECT 1 FROM users WHERE email=?', change.email)) throw new AppError(409, 'This email is already in use.')
      const userId = randomUUID()
      run(`INSERT INTO users (id,academy_id,email,first_name,last_name,role,password_hash,created_at,level)
        VALUES (?,?,?,?,?,?,?,?,?)`, userId, academyId, change.email, change.firstName, change.lastName, change.role, hash, now(), change.level ?? DEFAULT_LEVEL)
      run("INSERT INTO user_preferences (user_id,value) VALUES (?,json_object('language','es'))", userId)
      auditAccount(user.id, academyId, 'user_create')
      return { email: { address: change.email, name: change.firstName, locale: 'es' as const, kind: 'create' as const } }
    }
    const target = one<Account>(selectAccount + ' WHERE u.id=? AND u.role<>\'SUPER_ADMIN\' AND (?=1 OR (u.academy_id=? AND u.role IN (\'TEACHER\',\'STUDENT\')))',
      change.userId, Number(platform), user.academyId)
    if (!target?.academy_id) throw new AppError(404, 'Managed account not found.')
    // Personal Workspace practice is private to its owner. A password reset or
    // edit by an administrator would let them sign in and read it.
    if (target.academy_id === personalAcademyId) throw new AppError(403, 'Personal Workspace belongs to its owner and cannot be managed by administrators.')
    if (change.action === 'delete') {
      if (target.id === user.id) throw new AppError(403, 'You cannot delete your own account.')
      if (target.active) throw new AppError(409, 'Deactivate this account before deleting it.')
      const removal = removeUserData({ id: target.id, academy_id: target.academy_id, email: target.email })
      auditAccount(user.id, target.academy_id, 'user_delete')
      return { removal }
    }
    if (change.action === 'edit') {
      if (one('SELECT 1 FROM users WHERE email=? AND id<>?', change.email, target.id)) throw new AppError(409, 'This email is already in use.')
      run('UPDATE users SET first_name=?,last_name=?,email=? WHERE id=?', change.firstName, change.lastName, change.email, target.id)
    }
    if (change.action === 'level') {
      if (target.role !== 'TEACHER' && target.role !== 'STUDENT') throw new AppError(400, 'Only teachers and students take an exam level.')
      run('UPDATE users SET level=? WHERE id=?', change.level, target.id)
      if (target.role === 'STUDENT') {
        withPractice({ userId: target.id, academyId: target.academy_id, studentLevel: change.level }, () => ensureStarterDemo(change.level))
      }
      auditAccount(user.id, target.academy_id, 'level_' + change.level)
      return {}
    }
    if (change.action === 'ai') {
      if (target.role !== 'TEACHER' && target.role !== 'STUDENT') throw new AppError(400, 'Only teachers and students use AI.')
      run('UPDATE users SET ai_blocked=? WHERE id=?', Number(change.blocked), target.id)
      auditAccount(user.id, target.academy_id, change.blocked ? 'ai_block' : 'ai_allow')
      return {}
    }
    if (change.action === 'ai-budget') {
      if (target.role !== 'STUDENT') throw new AppError(400, 'Only students can have an individual AI limit.')
      if (change.monthlyBudgetCents === null) {
        run('DELETE FROM budget_limits WHERE academy_id=? AND user_id=?', target.academy_id, target.id)
      } else {
        run(`INSERT INTO budget_limits (academy_id,user_id,month_limit_micros) VALUES (?,?,?)
          ON CONFLICT(academy_id,user_id) DO UPDATE SET month_limit_micros=excluded.month_limit_micros`,
          target.academy_id, target.id, change.monthlyBudgetCents * 10_000)
      }
      auditAccount(user.id, target.academy_id, change.monthlyBudgetCents === null ? 'ai_budget_clear' : 'ai_budget_set')
      return {}
    }
    if (change.action === 'parts-only') {
      if (target.role !== 'TEACHER' && target.role !== 'STUDENT') throw new AppError(400, 'Only teachers and students create exams.')
      run('UPDATE users SET parts_only=? WHERE id=?', Number(change.partsOnly), target.id)
      auditAccount(user.id, target.academy_id, change.partsOnly ? 'parts_only_on' : 'parts_only_off')
      return {}
    }
    if (change.action === 'status') run('UPDATE users SET active=? WHERE id=?', Number(change.active), target.id)
    if (change.action === 'reset') run('UPDATE users SET password_hash=?,must_change_password=1 WHERE id=?', hash, target.id)
    auditAccount(user.id, target.academy_id, 'user_' + change.action)
    if (change.action === 'reset') return { closed: { academyId: target.academy_id, userId: target.id }, email: { address: target.email, name: target.first_name, locale: studentLanguage(target.id), kind: 'reset' as const } }
    if (change.action === 'status' && !change.active) return { closed: { academyId: target.academy_id, userId: target.id } }
    return {}
  })
  if ('closed' in outcome && outcome.closed) closeWorkspaceVoice(outcome.closed.academyId, outcome.closed.userId)
  if ('removal' in outcome && outcome.removal) {
    for (const runId of outcome.removal.runIds) cancelGeneration(runId)
    await unlinkMedia(outcome.removal.files)
  }
  const emailSent = 'email' in outcome && outcome.email && temporaryPassword
    ? await sendAccessEmail(outcome.email, temporaryPassword) : undefined
  return { ...academyAccounts(user), emailSent }
}

function auditAccount(actorId: string, academyId: string, action: string) {
  run("INSERT INTO audit_logs (id,actor_id,academy_id,action,result,created_at) VALUES (?,?,?,?,'completed',?)", randomUUID(), actorId, academyId, action, now())
}
