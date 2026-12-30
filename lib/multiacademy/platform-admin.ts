import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { all, AppError, now, one, run, transaction } from '../db'
import { closeWorkspaceVoice } from '../voice'
import { hashPassword, type Identity } from './auth'
import { openAIKeyPattern, sealCredential } from './secrets'
import { sendAccessEmail } from './access-email'

const id = z.string().min(1).max(100)
const email = z.email().max(254).transform(value => value.toLowerCase())
const text = (length: number) => z.string().trim().max(length)
const cents = z.int().min(0).max(100_000_000)
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const code = text(32).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase())
const fields = {
  name: text(120).min(1), code, contactEmail: email, country: text(80).min(1),
  phone: text(40), address: text(300), notes: text(1500),
}
const changeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), ...fields, monthlyBudgetCents: cents, administrator: z.object({
    firstName: text(80).min(1), lastName: text(80).min(1), email,
  }).strict().nullable() }),
  z.object({ action: z.literal('edit'), academyId: id, ...fields }),
  z.object({ action: z.literal('status'), academyId: id, active: z.boolean() }),
  z.object({ action: z.literal('budget'), academyId: id, monthlyBudgetCents: cents }),
  z.object({ action: z.literal('credential-save'), academyId: id, key: z.string().trim().regex(openAIKeyPattern) }),
  z.object({ action: z.literal('credential-status'), academyId: id, active: z.boolean() }),
  z.object({ action: z.literal('credential-remove'), academyId: id }),
  z.object({ action: z.literal('credential-share'), academyId: id, sourceAcademyId: id }),
  z.object({ action: z.literal('expense-add'), academyId: id, amountCents: cents.min(1), date: z.iso.date(), description: text(300).min(1) }),
  z.object({ action: z.literal('expense-void'), academyId: id, expenseId: id }),
])

export function requirePlatformAdministrator(user: Identity) {
  if (user.role !== 'SUPER_ADMIN' || user.academyId !== null || !one(
    "SELECT 1 FROM users WHERE id=? AND active=1 AND role='SUPER_ADMIN' AND academy_id IS NULL", user.id,
  )) throw new AppError(403, 'Only the platform administrator can manage academies, credentials and spending.')
}

export function localMonth(date: string | Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', timeZone: 'Europe/Madrid' }).formatToParts(new Date(date))
  return parts.find(item => item.type === 'year')!.value + '-' + parts.find(item => item.type === 'month')!.value
}

type AcademyRow = {
  id: string; name: string; code: string; contact_email: string; country: string; phone: string | null;
  address: string | null; notes: string; active: number; monthly_budget_micros: number;
  last_four: string | null; api_enabled: number | null; updated_at: string | null;
}
type Expense = { id: string; academy_id: string; amount_micros: number; expense_date: string; description: string; voided_at: string | null }

export function platformAcademies(user: Identity, rawMonth?: string | null) {
  requirePlatformAdministrator(user)
  const month = rawMonth ? monthSchema.parse(rawMonth) : localMonth()
  return { month, academies: academyOverview(month) }
}

/** Per-academy budget and spend for a month. Callers must authorise the request first. */
export function academyOverview(month: string) {
  const expenses = all<Expense>(`SELECT id,academy_id,amount_micros,expense_date,description,voided_at FROM academy_expenses
    WHERE expense_date LIKE ? ORDER BY expense_date DESC,created_at DESC`, month + '-%')
  const provider = all<{ academy_id: string; used: number; reserved: number }>(`SELECT o.academy_id,
    COALESCE(SUM(u.amount) FILTER(WHERE u.state<>'reserved'),0) AS used,
    COALESCE(SUM(u.amount) FILTER(WHERE u.state='reserved'),0) AS reserved
    FROM usage u JOIN personal_usage o ON o.usage_id=u.id WHERE u.month=? GROUP BY o.academy_id`, month)
  const academies = all<AcademyRow>(`SELECT a.id,a.name,a.code,a.contact_email,a.country,a.phone,a.address,a.notes,a.active,
    a.monthly_budget_micros,c.last_four,c.updated_at,
    CASE WHEN c.id IS NULL THEN NULL ELSE s.api_enabled AND c.active END AS api_enabled
    FROM academies a LEFT JOIN academy_settings s ON s.academy_id=a.id LEFT JOIN api_credentials c ON c.id=s.credential_id
    ORDER BY a.name`).map(row => {
    const ledger = expenses.filter(expense => expense.academy_id === row.id)
    const meter = provider.find(item => item.academy_id === row.id)
    const manualMicros = ledger.reduce((sum, item) => item.voided_at ? sum : sum + item.amount_micros, 0)
    const providerMicros = meter?.used ?? 0
    const reservedMicros = meter?.reserved ?? 0
    const usedMicros = manualMicros + providerMicros
    return {
      id: row.id, name: row.name, code: row.code, contactEmail: row.contact_email, country: row.country,
      phone: row.phone ?? '', address: row.address ?? '', notes: row.notes, active: Boolean(row.active),
      monthlyBudgetMicros: row.monthly_budget_micros, usedMicros, manualMicros, providerMicros, reservedMicros,
      remainingMicros: row.monthly_budget_micros - usedMicros - reservedMicros,
      credential: row.last_four === null ? null : { lastFour: row.last_four, active: Boolean(row.api_enabled), updatedAt: row.updated_at! },
      expenses: ledger.map(expense => ({ ...expense })),
    }
  })
  return academies
}

function audit(user: Identity, academyId: string, action: string) {
  run("INSERT INTO audit_logs (id,actor_id,academy_id,action,result,created_at) VALUES (?,?,?,?,'completed',?)",
    randomUUID(), user.id, academyId, action, now())
}

function assignCredential(academyId: string, credentialId: string | null) {
  const previous = one<{ credential_id: string | null; api_enabled: number }>('SELECT credential_id, api_enabled FROM academy_settings WHERE academy_id=?', academyId)
  // Replacing or sharing a key must not silently switch AI back on for an academy the administrator disabled.
  // A first assignment is enabled, and removing the key always disables it.
  const enabled = credentialId === null ? 0 : previous?.credential_id ? previous.api_enabled : 1
  run(`INSERT INTO academy_settings (academy_id,credential_id,api_enabled) VALUES (?,?,?)
    ON CONFLICT(academy_id) DO UPDATE SET credential_id=excluded.credential_id,api_enabled=excluded.api_enabled`,
    academyId, credentialId, enabled)
  if (previous?.credential_id && previous.credential_id !== credentialId) {
    run('DELETE FROM api_credentials WHERE id=? AND NOT EXISTS (SELECT 1 FROM academy_settings WHERE credential_id=?)',
      previous.credential_id, previous.credential_id)
  }
}

async function createAcademy(user: Identity, input: Extract<z.infer<typeof changeSchema>, { action: 'create' }>) {
  const admin = input.administrator
  const temporaryPassword = admin ? randomBytes(18).toString('base64url') : null
  const passwordHash = temporaryPassword ? await hashPassword(temporaryPassword) : null
  const academyId = randomUUID()
  transaction(() => {
    requirePlatformAdministrator(user)
    if (one('SELECT 1 FROM academies WHERE code=?', input.code)) throw new AppError(409, 'This academy code is already in use.')
    if (admin && one('SELECT 1 FROM users WHERE email=?', admin.email)) throw new AppError(409, 'This administrator email is already in use.')
    run(`INSERT INTO academies (id,name,code,contact_email,country,phone,address,notes,created_at,monthly_budget_micros)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, academyId, input.name, input.code, input.contactEmail, input.country, input.phone,
      input.address, input.notes, now(), input.monthlyBudgetCents * 10_000)
    audit(user, academyId, 'academy_create')
    if (admin) {
      const userId = randomUUID()
      run(`INSERT INTO users (id,academy_id,email,first_name,last_name,role,password_hash,created_at)
        VALUES (?,?,?,?,?,'ACADEMY_ADMIN',?,?)`, userId, academyId, admin.email, admin.firstName, admin.lastName, passwordHash, now())
      run("INSERT INTO user_preferences (user_id,value) VALUES (?,json_object('language','es'))", userId)
      audit(user, academyId, 'academy_admin_create')
    }
  })
  const emailSent = admin && temporaryPassword ? await sendAccessEmail({ address: admin.email, name: admin.firstName, locale: 'es', kind: 'create' }, temporaryPassword) : undefined
  return { academyId, emailSent }
}

export async function platformChange(user: Identity, payload: unknown, rawMonth?: string | null) {
  requirePlatformAdministrator(user)
  const month = rawMonth ? monthSchema.parse(rawMonth) : localMonth()
  const input = changeSchema.parse(payload)
  if (input.action === 'create') return { ...await createAcademy(user, input), month }
  const academyId = input.academyId
  if (!one('SELECT 1 FROM academies WHERE id=?', academyId)) throw new AppError(404, 'Academy not found.')
  const credentialId = input.action === 'credential-save' ? randomUUID() : null
  let protectedKey: Buffer | null = null
  let linkedAcademies: string[] = []
  if (input.action === 'credential-save' && credentialId) {
    try { protectedKey = sealCredential(input.key, credentialId) }
    catch { throw new AppError(503, 'The server could not encrypt this key. Check the local credential storage configuration.') }
  }
  transaction(() => {
    switch (input.action) {
      case 'edit':
        if (one('SELECT 1 FROM academies WHERE code=? AND id<>?', input.code, academyId)) throw new AppError(409, 'This academy code is already in use.')
        run('UPDATE academies SET name=?,code=?,contact_email=?,country=?,phone=?,address=?,notes=? WHERE id=?',
          input.name, input.code, input.contactEmail, input.country, input.phone, input.address, input.notes, academyId)
        break
      case 'status':
        run('UPDATE academies SET active=? WHERE id=?', Number(input.active), academyId)
        break
      case 'budget':
        run('UPDATE academies SET monthly_budget_micros=? WHERE id=?', input.monthlyBudgetCents * 10_000, academyId)
        break
      case 'credential-save': {
        // Academies linked to the replaced key would otherwise keep using the old key and never see the change.
        const previousId = one<{ credential_id: string }>('SELECT credential_id FROM academy_settings WHERE academy_id=? AND credential_id IS NOT NULL', academyId)?.credential_id
        const linked = previousId ? all<{ academy_id: string }>('SELECT academy_id FROM academy_settings WHERE credential_id=? AND academy_id<>?', previousId, academyId) : []
        run('INSERT INTO api_credentials (id,encrypted_value,last_four,updated_at) VALUES (?,?,?,?)',
          credentialId, protectedKey, input.key.slice(-4), now())
        assignCredential(academyId, credentialId)
        for (const { academy_id } of linked) assignCredential(academy_id, credentialId)
        linkedAcademies = linked.map(item => item.academy_id)
        break
      }
      case 'credential-remove':
        assignCredential(academyId, null)
        break
      case 'credential-status':
        if (!run('UPDATE academy_settings SET api_enabled=? WHERE academy_id=? AND credential_id IS NOT NULL',
          Number(input.active), academyId).changes) throw new AppError(404, 'Save or assign a credential first.')
        break
      case 'credential-share': {
        if (input.sourceAcademyId === academyId) throw new AppError(400, 'Choose another academy.')
        const source = one<{ credential_id: string }>('SELECT credential_id FROM academy_settings WHERE academy_id=? AND credential_id IS NOT NULL', input.sourceAcademyId)
        if (!source) throw new AppError(404, 'The source academy does not have a credential.')
        assignCredential(academyId, source.credential_id)
        break
      }
      case 'expense-add':
        run('INSERT INTO academy_expenses (id,academy_id,amount_micros,expense_date,description,actor_id,created_at) VALUES (?,?,?,?,?,?,?)',
          randomUUID(), academyId, input.amountCents * 10_000, input.date, input.description, user.id, now())
        break
      case 'expense-void':
        if (!run('UPDATE academy_expenses SET voided_at=? WHERE id=? AND academy_id=? AND voided_at IS NULL',
          now(), input.expenseId, academyId).changes) throw new AppError(404, 'Active expense not found.')
        break
    }
    audit(user, academyId, 'platform_' + input.action)
  })
  if ((input.action === 'status' && !input.active) ||
      (input.action === 'credential-status' && !input.active) ||
      ['credential-save', 'credential-share', 'credential-remove'].includes(input.action)) closeWorkspaceVoice(academyId)
  for (const linked of linkedAcademies) closeWorkspaceVoice(linked)
  return { academyId, month }
}
