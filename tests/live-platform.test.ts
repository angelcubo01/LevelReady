import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest, NextResponse } from 'next/server'
import { AuthenticationService, hashPassword } from '../lib/multiacademy/auth'
import { initializePlatform } from '../lib/multiacademy/platform-installation'
import { withPractice } from '../lib/multiacademy/practice-context'

test('real platform manages academies, isolated practice, credentials and shared academy budgets', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'b2-live-'))
  process.env.B2_DATA_DIR = directory
  process.env.B2_CREDENTIAL_MASTER_KEY = 'ab'.repeat(32)
  process.env.OPENAI_API_KEY = 'sk-fake-global-do-not-use'
  const { database, paid, getUsage, reserve, settle } = await import('../lib/db')
  const { GET, POST } = await import('../app/api/[...route]/route')
  const { apiKey } = await import('../lib/credentials')
  const { saveMedia } = await import('../lib/media')
  const db = database()
  const password = 'Local fixture password 2026'
  const fixtureHash = await hashPassword(password)
  try {
    initializePlatform(db, 'admin@example.test', await hashPassword(password))
    const host = '127.0.0.1:3000'
    const origin = 'http://' + host
    async function request(route: string[], cookie?: string, payload?: object) {
      const method = payload ? 'POST' : 'GET'
      const req = new NextRequest(origin + '/api/' + route.join('/'), {
        method, headers: { host, origin, ...(cookie ? { cookie } : {}) },
        body: payload ? JSON.stringify(payload) : undefined,
      })
      const res = await (payload ? POST : GET)(req, { params: Promise.resolve({ route }) })
      const token = res instanceof NextResponse ? res.cookies.get('b2ready-workspace-session')?.value : undefined
      return { status: res.status, cookie: token ? 'b2ready-workspace-session=' + token : undefined, response: res }
    }
    async function login(email: string, value = password) {
      const response = await request(['workspace-session', 'sign-in'], undefined, { email, password: value, remember: false })
      assert.equal(response.status, 200, email)
      return response.cookie!
    }
    async function createAcademy(admin: string, code: string, administrator: string) {
      const result = await request(['platform'], admin, {
        action: 'create', code, name: code + ' Academy', contactEmail: administrator, country: 'GB', phone: '', address: '', notes: '',
        monthlyBudgetCents: 500,
        administrator: { firstName: 'First', lastName: 'Admin', email: administrator },
      })
      assert.equal(result.status, 200)
      db.prepare('UPDATE users SET password_hash=? WHERE email=?').run(fixtureHash, administrator)
      return (await result.response.json()).academyId as string
    }
    async function createStudent(admin: string, email: string) {
      const result = await request(['accounts'], admin, { action: 'create', firstName: 'First', lastName: 'Student', role: 'STUDENT', email })
      assert.equal(result.status, 200)
      db.prepare('UPDATE users SET password_hash=? WHERE email=?').run(fixtureHash, email)
      return db.prepare('SELECT id FROM users WHERE email=?').get(email)?.id as string
    }
    async function finishFirstLogin(email: string) {
      const temporary = await login(email)
      assert.equal((await request(['runs'], temporary)).status, 403)
      const newPassword = password + ' new'
      const changed = await request(['workspace-session', 'change-password'], temporary, { currentPassword: password, newPassword })
      assert.equal(changed.status, 200)
      assert.ok(changed.cookie, 'changing the temporary password signs the user straight in')
      // Administrators have no practice library, so check the session itself rather than a practice route.
      const continued = new AuthenticationService(db).session(changed.cookie.split('=')[1])
      assert.equal(continued?.email, email)
      assert.equal(continued?.mustChangePassword, false)
      assert.equal(new AuthenticationService(db).session(temporary.split('=')[1]), null, 'the temporary session is revoked')
      return changed.cookie
    }
    assert.equal((await request(['platform'])).status, 401)
    assert.equal((await request(['demo', 'platform'])).status, 404)
    const root = await finishFirstLogin('admin@example.test')
    const aId = await createAcademy(root, 'FIRST', 'a@example.test')
    const bId = await createAcademy(root, 'SECOND', 'b@example.test')
    const aAdmin = await finishFirstLogin('a@example.test')
    const bAdmin = await finishFirstLogin('b@example.test')
    assert.equal((await request(['platform'], aAdmin)).status, 403)
    assert.equal((await request(['platform'], aAdmin, { action: 'budget', academyId: aId, monthlyBudgetCents: 100 })).status, 403)
    const studentId = await createStudent(aAdmin, 'learner@example.test')
    const peerId = await createStudent(aAdmin, 'peer@example.test')
    await createStudent(bAdmin, 'outsider@example.test')
    const student = await finishFirstLogin('learner@example.test')
    const peer = await finishFirstLogin('peer@example.test')
    const outsider = await finishFirstLogin('outsider@example.test')
    const foreign = await request(['accounts'], bAdmin, { action: 'status', userId: studentId, active: false })
    assert.equal(foreign.status, 404)

    const createRun = { scope: { mode: 'exam' }, source: 'demo' }
    const first = await request(['runs'], student, createRun)
    assert.equal(first.status, 201)
    const exam = await first.response.json()
    const second = await request(['runs'], peer, createRun)
    assert.equal(second.status, 201)
    assert.equal(exam.materialNumber, 1)
    assert.equal((await second.response.json()).materialNumber, 1)
    for (const otherUser of [peer, outsider]) {
      assert.equal((await request(['runs', exam.id], otherUser)).status, 404)
      assert.equal((await request(['print', exam.id], otherUser)).status, 404)
    }
    const attempt = await request(['runs', exam.id, 'start'], student, { paper: 'reading', timed: false })
    assert.equal(attempt.status, 200)
    const attemptId = (await attempt.response.json()).id
    assert.equal((await request(['attempts', attemptId], peer)).status, 404)
    const scope = { userId: studentId, academyId: aId }
    const saved = await withPractice(scope, () => saveMedia(Buffer.from('test only'), 'audio/wav', 1, [], attemptId))
    const file = ['assets', saved.url.split('/').at(-1)!]
    assert.equal((await request(file, student)).status, 200)
    const ranged = await GET(new NextRequest(origin + '/api/' + file.join('/'), { headers: { host, origin, cookie: student, range: 'bytes=5-8' } }),
      { params: Promise.resolve({ route: file }) })
    assert.equal(ranged.status, 206)
    assert.equal(ranged.headers.get('content-range'), 'bytes 5-8/9')
    assert.equal(await ranged.text(), 'only')
    assert.equal((await request(file, peer)).status, 404)
    assert.equal((await request(file, outsider)).status, 404)

    const credential = 'sk-fixture-' + randomUUID()
    const config = await request(['platform'], root, { action: 'credential-save', academyId: aId, key: credential })
    assert.equal(config.status, 200)
    assert.ok(!(await config.response.text()).includes(credential))
    assert.equal(withPractice(scope, apiKey), credential)
    assert.equal(apiKey(), '', 'no global key in live mode')
    const outsiderScope = { userId: db.prepare("SELECT id FROM users WHERE email='outsider@example.test'").get()?.id as string, academyId: bId }
    assert.equal(withPractice(outsiderScope, apiKey), '')
    assert.equal((await request(['budget'], aAdmin, { amount: 100 })).status, 403)
    await withPractice(scope, () => paid('Fixture grading', 2, async () => ({ value: true, eur: 1.5 })))
    assert.equal(withPractice({ userId: peerId, academyId: aId }, getUsage).used, 1.5)
    assert.equal(withPractice(outsiderScope, getUsage).used, 0)
    const cap = { action: 'ai-budget', userId: studentId, monthlyBudgetCents: 160 }
    assert.equal((await request(['accounts'], bAdmin, cap)).status, 404)
    assert.equal((await request(['accounts'], student, cap)).status, 403)
    const limited = await request(['accounts'], aAdmin, cap)
    assert.equal(limited.status, 200)
    const cappedAccounts = (await limited.response.json()).accounts
    assert.equal(cappedAccounts.find((item: { id: string }) => item.id === studentId).ai_budget_micros, 1_600_000)
    assert.equal(cappedAccounts.find((item: { id: string }) => item.id === peerId).ai_budget_micros, null)
    assert.throws(() => withPractice(scope, () => reserve('Student over cap', 0.11)), { code: 'account-budget' })
    const firstHold = withPractice(scope, () => reserve('Student in flight', 0.06))
    assert.throws(() => withPractice(scope, () => reserve('Student second request', 0.06)), { code: 'reserved' })
    settle(firstHold, 0)
    const anotherHold = withPractice({ userId: peerId, academyId: aId }, () => reserve('Peer request', 0.11))
    settle(anotherHold, 0)
    const tooMuch = await request(['runs'], student, { ...createRun, source: 'ai' })
    assert.equal(tooMuch.status, 402)
    assert.equal((await tooMuch.response.json()).code, 'account-budget')
    assert.equal((await request(['accounts'], aAdmin, { ...cap, monthlyBudgetCents: 0 })).status, 200)
    assert.equal((await (await request(['studio-status'], student)).response.json()).ai, false)
    assert.equal((await (await request(['studio-status'], peer)).response.json()).ai, true)
    assert.equal((await request(['accounts'], aAdmin, { ...cap, monthlyBudgetCents: null })).status, 200)
    assert.equal((await (await request(['studio-status'], student)).response.json()).ai, true)
    const usage = await (await request(['platform'], root)).response.json()
    assert.equal(usage.academies.find((academy: {id: string}) => academy.id === aId).providerMicros, 1_500_000)
    const expense = { action: 'expense-add', academyId: aId, amountCents: 200, date: usage.month + '-01', description: 'Manual charge' }
    assert.equal((await request(['platform'], root, expense)).status, 200)
    const platformInsights = await (await request(['insights'], root)).response.json()
    assert.equal(platformInsights.scope, 'platform')
    assert.ok(platformInsights.academies.some((academy: { id: string }) => academy.id === aId))
    assert.equal(platformInsights.totals.activeUsers >= 4, true)
    const academyInsights = await request(['insights'], aAdmin)
    assert.equal(academyInsights.status, 200)
    const scoped = await academyInsights.response.json()
    assert.equal(scoped.scope, 'academy')
    assert.ok(!JSON.stringify(scoped).includes(bId), 'academy administrators must not see other academies')
    assert.equal((await request(['insights'], student)).status, 403)

    const leaverId = await createStudent(aAdmin, 'leaver@example.test')
    assert.equal((await request(['accounts'], aAdmin, { action: 'delete', userId: leaverId })).status, 409, 'deactivate before deleting')
    assert.equal((await request(['accounts'], bAdmin, { action: 'status', userId: leaverId, active: false })).status, 404)
    assert.equal((await request(['accounts'], aAdmin, { action: 'status', userId: leaverId, active: false })).status, 200)
    assert.equal((await request(['accounts'], aAdmin, { action: 'delete', userId: leaverId })).status, 200)
    assert.equal(db.prepare('SELECT 1 FROM users WHERE id=?').get(leaverId), undefined)
    assert.equal((await request(['accounts'], aAdmin, { action: 'delete', userId: studentId })).status, 409, 'active users cannot be deleted')

    const levelChange = { action: 'level', userId: studentId, level: 'b1' }
    assert.equal((await request(['accounts'], bAdmin, levelChange)).status, 404)
    assert.equal((await request(['accounts'], aAdmin, levelChange)).status, 200)
    assert.equal((await (await request(['studio-status'], student)).response.json()).level, 'b1', 'the existing session reflects the new level')
    const currentRuns = (await (await request(['runs'], student)).response.json())
    assert.equal(currentRuns.length, 1)
    assert.equal(currentRuns[0].level, 'b1')
    assert.equal(currentRuns[0].source, 'demo')
    assert.equal(currentRuns[0].units.length, 16)
    assert.ok(currentRuns[0].units.every((unit: { state: string }) => unit.state === 'ready'))
    assert.equal((await request(['runs', exam.id], student)).status, 404)
    assert.equal((await request(['attempts', attemptId], student)).status, 404)
    assert.equal((await request(['print', exam.id], student)).status, 404)
    assert.equal((await request(['accounts'], aAdmin, levelChange)).status, 200)
    assert.deepEqual((await (await request(['runs'], student)).response.json()).map((item: { id: string }) => item.id), [currentRuns[0].id])
    assert.equal((await request(['accounts'], aAdmin, { ...levelChange, level: 'b2' })).status, 200)
    assert.equal((await request(['attempts', attemptId], student)).status, 200, 'the previous exam remains available when returning to its level')

    const models = await (await request(['admin-models'], root)).response.json()
    const textModels = models.cards.filter((card: { jobs: string[] }) => card.jobs.includes('text')).map((card: { id: string }) => card.id)
    assert.ok(textModels.length >= 2, 'needs two text models to test overrides')
    const [platformText, academyText] = textModels
    assert.equal((await request(['admin-models'], aAdmin, { action: 'save', academyId: null, changes: { text: platformText } })).status, 403)
    assert.equal((await request(['admin-models'], root, { action: 'save', academyId: null, changes: { text: platformText } })).status, 200)
    assert.equal((await request(['admin-models'], root, { action: 'save', academyId: aId, changes: { text: academyText } })).status, 200)
    const { selectedModels } = await import('../lib/models')
    assert.equal(withPractice(scope, selectedModels).text, academyText, 'academy override applies to its learners')
    assert.equal(withPractice(outsiderScope, selectedModels).text, platformText, 'other academies keep the platform default')
    assert.equal((await request(['admin-models'], root, { action: 'save', academyId: aId, changes: { text: null } })).status, 200)
    assert.equal(withPractice(scope, selectedModels).text, platformText, 'clearing the override falls back to the platform default')
    await assert.rejects(withPractice(scope, () => paid('Blocked request', 2, async () => { throw new Error('Unreachable provider') })), /remaining budget/)
    const disabled = await request(['platform'], root, { action: 'credential-status', academyId: aId, active: false })
    assert.equal(disabled.status, 200)
    assert.equal(withPractice(scope, apiKey), '')
    // Rotating the key of a disabled academy keeps AI off until the administrator turns it back on.
    const rotated = 'sk-fixture-' + randomUUID()
    assert.equal((await request(['platform'], root, { action: 'credential-save', academyId: aId, key: rotated })).status, 200)
    assert.equal(withPractice(scope, apiKey), '', 'a new key must not re-enable a disabled academy')
    assert.equal((await request(['platform'], root, { action: 'credential-status', academyId: aId, active: true })).status, 200)
    assert.equal(withPractice(scope, apiKey), rotated)
    // An academy that shares the key follows a later rotation instead of keeping the old one.
    assert.equal((await request(['platform'], root, { action: 'credential-share', academyId: bId, sourceAcademyId: aId })).status, 200)
    assert.equal(withPractice(outsiderScope, apiKey), rotated)
    const replacement = 'sk-fixture-' + randomUUID()
    assert.equal((await request(['platform'], root, { action: 'credential-save', academyId: aId, key: replacement })).status, 200)
    assert.equal(withPractice(scope, apiKey), replacement)
    assert.equal(withPractice(outsiderScope, apiKey), replacement, 'academies sharing a key receive the replacement')
    const suspended = await request(['platform'], root, { action: 'status', academyId: aId, active: false })
    assert.equal(suspended.status, 200)
    assert.equal((await request(['runs'], student)).status, 401)
    assert.equal((await request(['runs'], outsider)).status, 200)
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }) }
})
