import { all } from '../db'
import { PAPER_IDS } from '../exam'
import type { Identity } from './auth'
import { requireManager } from './accounts'
import { academyOverview, localMonth, monthSchema } from './platform-admin'

const DAY = 86_400_000
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Calendar day (YYYY-MM-DD) in the same time zone that billing months use. */
const madridDay = (value: number | string) => dayFormat.format(new Date(value))

type PersonRow = {
  id: string; first_name: string; last_name: string; email: string; role: string; active: number
  academy_id: string; academy_name: string; last_login_at: string | null
}
type Person = {
  id: string; name: string; email: string; role: string; active: boolean; academyId: string; academy: string
  lastLoginAt: string | null; attempts: number; exams: number; spendMicros: number
}

/** Usage figures for the administration overview. Platform administrators see every academy; academy administrators see their own. */
export function adminInsights(user: Identity, rawMonth?: string | null, onlyAcademy?: string | null) {
  requireManager(user)
  // A platform administrator may narrow the view to one academy; an academy administrator always sees their own.
  const narrowed = user.role === 'SUPER_ADMIN' && onlyAcademy ? onlyAcademy : null
  const platform = user.role === 'SUPER_ADMIN' && !narrowed
  const academyId = narrowed ?? user.academyId
  const month = rawMonth ? monthSchema.parse(rawMonth) : localMonth()
  const [year, monthNumber] = month.split('-').map(Number)
  const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  // Query a day either side, then keep only the days that belong to the billing month.
  const from = Date.UTC(year, monthNumber - 1, 1) - DAY
  const to = Date.UTC(year, monthNumber, 1) + DAY
  const today = madridDay(Date.now())
  const elapsed = today.slice(0, 7) === month ? Number(today.slice(8)) : today.slice(0, 7) > month ? dayCount : 0

  const days = Array.from({ length: dayCount }, (_, index) => ({
    date: month + '-' + String(index + 1).padStart(2, '0'), spendMicros: 0, attempts: 0, learners: 0,
  }))
  const learnersByDay = days.map(() => new Set<string>())
  const dayIndex = (date: string) => date.startsWith(month + '-') ? Number(date.slice(8)) - 1 : -1

  const people = new Map<string, Person>()
  for (const row of all<PersonRow>(`SELECT u.id,u.first_name,u.last_name,u.email,u.role,u.active,u.academy_id,u.last_login_at,
      a.name AS academy_name FROM users u JOIN academies a ON a.id=u.academy_id
      WHERE u.role<>'SUPER_ADMIN' AND (?=1 OR u.academy_id=?)`, Number(platform), academyId)) {
    people.set(row.id, {
      id: row.id, name: row.first_name + ' ' + row.last_name, email: row.email, role: row.role, active: Boolean(row.active),
      academyId: row.academy_id, academy: row.academy_name, lastLoginAt: row.last_login_at, attempts: 0, exams: 0, spendMicros: 0,
    })
  }

  const attemptsByAcademy = new Map<string, number>()
  const papers = new Map<string, number>(PAPER_IDS.map(paper => [paper, 0]))
  const learners = new Set<string>()
  let attempts = 0
  for (const row of all<{ started_at: number; paper: string; user_id: string; academy_id: string }>(
    `SELECT a.started_at,a.paper,o.user_id,o.academy_id FROM attempts a JOIN run_ownership o ON o.run_id=a.run_id
      WHERE a.started_at BETWEEN ? AND ? AND (?=1 OR o.academy_id=?)`, from, to, Number(platform), academyId)) {
    const index = dayIndex(madridDay(row.started_at))
    if (index < 0) continue
    attempts++
    days[index].attempts++
    learnersByDay[index].add(row.user_id)
    learners.add(row.user_id)
    papers.set(row.paper, (papers.get(row.paper) ?? 0) + 1)
    attemptsByAcademy.set(row.academy_id, (attemptsByAcademy.get(row.academy_id) ?? 0) + 1)
    const person = people.get(row.user_id)
    if (person) person.attempts++
  }

  let exams = 0
  for (const row of all<{ created_at: string; user_id: string }>(
    `SELECT r.created_at,o.user_id FROM runs r JOIN run_ownership o ON o.run_id=r.id
      WHERE json_extract(r.scope,'$.mode')='exam' AND r.created_at BETWEEN ? AND ? AND (?=1 OR o.academy_id=?)`,
    new Date(from).toISOString(), new Date(to).toISOString(), Number(platform), academyId)) {
    if (dayIndex(madridDay(row.created_at)) < 0) continue
    exams++
    const person = people.get(row.user_id)
    if (person) person.exams++
  }

  const kinds = new Map<string, number>()
  for (const row of all<{ kind: string; amount: number; created_at: string; user_id: string }>(
    `SELECT u.kind,u.amount,u.created_at,p.user_id FROM usage u JOIN personal_usage p ON p.usage_id=u.id
      WHERE u.month=? AND u.state<>'reserved' AND (?=1 OR p.academy_id=?)`, month, Number(platform), academyId)) {
    const index = dayIndex(madridDay(row.created_at))
    if (index >= 0) days[index].spendMicros += row.amount
    kinds.set(row.kind, (kinds.get(row.kind) ?? 0) + row.amount)
    const person = people.get(row.user_id)
    if (person) person.spendMicros += row.amount
  }

  const overview = academyOverview(month).filter(item => platform || item.id === academyId)
  for (const academy of overview) {
    for (const expense of academy.expenses) {
      if (expense.voided_at) continue
      const index = dayIndex(expense.expense_date)
      if (index >= 0) days[index].spendMicros += expense.amount_micros
      kinds.set('Manual expenses', (kinds.get('Manual expenses') ?? 0) + expense.amount_micros)
    }
  }
  days.forEach((item, index) => { item.learners = learnersByDay[index].size })

  const ranked = [...kinds].map(([kind, micros]) => ({ kind, micros })).sort((a, b) => b.micros - a.micros)
  const byKind = ranked.length > 7
    ? [...ranked.slice(0, 6), { kind: 'Other', micros: ranked.slice(6).reduce((sum, item) => sum + item.micros, 0) }]
    : ranked

  const accounts = [...people.values()]
  const activeAccounts = accounts.filter(person => person.active)
  const cutoff = Date.now() - 7 * DAY
  const academies = platform ? overview.map(item => ({
    id: item.id, name: item.name, active: item.active, aiEnabled: Boolean(item.credential?.active),
    users: activeAccounts.filter(person => person.academyId === item.id).length,
    attempts: attemptsByAcademy.get(item.id) ?? 0,
    budgetMicros: item.monthlyBudgetMicros, usedMicros: item.usedMicros,
  })).sort((a, b) => b.usedMicros - a.usedMicros || b.attempts - a.attempts || a.name.localeCompare(b.name)) : []

  return {
    month, elapsed, scope: platform ? 'platform' as const : 'academy' as const,
    totals: {
      activeUsers: activeAccounts.length,
      signedIn7d: activeAccounts.filter(person => person.lastLoginAt && Date.parse(person.lastLoginAt) >= cutoff).length,
      neverSignedIn: activeAccounts.filter(person => !person.lastLoginAt).length,
      learners: learners.size, attempts, exams,
      spendMicros: overview.reduce((sum, item) => sum + item.usedMicros, 0),
      budgetMicros: overview.reduce((sum, item) => sum + item.monthlyBudgetMicros, 0),
      reservedMicros: overview.reduce((sum, item) => sum + item.reservedMicros, 0),
    },
    days, byKind,
    byPaper: PAPER_IDS.map(paper => ({ paper, attempts: papers.get(paper) ?? 0 })),
    people: accounts.sort((a, b) => b.attempts - a.attempts || b.spendMicros - a.spendMicros || a.name.localeCompare(b.name)),
    academies,
  }
}
