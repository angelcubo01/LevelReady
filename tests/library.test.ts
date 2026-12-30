import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '../lib/multiacademy/auth'
import { initializePlatform } from '../lib/multiacademy/platform-installation'

test('every academy shares one library, closed to students until a teacher opens it', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'b2-library-'))
  process.env.B2_DATA_DIR = directory
  process.env.B2_CREDENTIAL_MASTER_KEY = 'cd'.repeat(32)
  delete process.env.OPENAI_API_KEY
  const { database } = await import('../lib/db')
  const { GET, POST, DELETE } = await import('../app/api/[...route]/route')
  const { saveMedia } = await import('../lib/media')
  const { withPractice } = await import('../lib/multiacademy/practice-context')
  const db = database()
  const originalFetch = globalThis.fetch
  const previousResendKey = process.env.RESEND_API_KEY
  const password = 'Local fixture password 2026'
  const fixtureHash = await hashPassword(password)
  try {
    initializePlatform(db, 'root@example.test', await hashPassword(password))
    const host = '127.0.0.1:3000'
    const origin = 'http://' + host
    async function call(method: 'GET' | 'POST' | 'DELETE', route: string[], cookie?: string, payload?: object, query = '') {
      const req = new NextRequest(origin + '/api/' + route.join('/') + query, {
        method, headers: { host, origin, ...(cookie ? { cookie } : {}) }, body: payload ? JSON.stringify(payload) : undefined,
      })
      const handler = method === 'GET' ? GET : method === 'POST' ? POST : DELETE
      const res = await handler(req, { params: Promise.resolve({ route }) })
      const token = res instanceof NextResponse ? res.cookies.get('b2ready-workspace-session')?.value : undefined
      return { status: res.status, cookie: token ? 'b2ready-workspace-session=' + token : undefined, json: async () => await res.json() }
    }
    const request = (route: string[], cookie?: string, payload?: object) => call(payload ? 'POST' : 'GET', route, cookie, payload)
    async function login(email: string, value = password) {
      const res = await request(['workspace-session', 'sign-in'], undefined, { email, password: value, remember: false })
      assert.equal(res.status, 200, email)
      return res.cookie!
    }
    async function firstLogin(email: string) {
      await request(['workspace-session', 'change-password'], await login(email), { currentPassword: password, newPassword: password + ' new' })
      return login(email, password + ' new')
    }
    const idOf = (email: string) => db.prepare('SELECT id FROM users WHERE email=?').get(email)?.id as string
    async function create(admin: string, role: string, email: string, level = 'b2') {
      const res = await request(['accounts'], admin, { action: 'create', firstName: role, lastName: email.split('@')[0], role, email, level })
      assert.equal(res.status, 200, email)
      db.prepare('UPDATE users SET password_hash=? WHERE email=?').run(fixtureHash, email)
      return idOf(email)
    }
    async function academy(code: string) {
      const made = await request(['platform'], root, {
        action: 'create', code, name: code + ' Academy', contactEmail: code + '@example.test', country: 'ES', phone: '', address: '', notes: '',
        monthlyBudgetCents: 500, administrator: { firstName: 'Admin', lastName: code, email: 'admin-' + code + '@example.test' },
      })
      assert.equal(made.status, 200)
      db.prepare('UPDATE users SET password_hash=? WHERE email=?').run(fixtureHash, 'admin-' + code + '@example.test')
      return { id: (await made.json()).academyId as string, admin: await firstLogin('admin-' + code + '@example.test') }
    }
    /** Tests have no AI provider, so free material stands in for AI material that finished generating. */
    async function aiMaterial(cookie: string, ownerId: string, academyId: string, scope: object) {
      const made = await request(['runs'], cookie, { scope, source: 'demo' })
      assert.equal(made.status, 201)
      const run = await made.json()
      db.prepare("UPDATE runs SET source='ai' WHERE id=?").run(run.id)
      const clip = await withPractice({ userId: ownerId, academyId }, () => saveMedia(Buffer.from('library recording ' + run.id), 'audio/wav', 1, []))
      const unit = db.prepare('SELECT paper,part,content FROM units WHERE run_id=? ORDER BY rowid LIMIT 1').get(run.id)!
      const content = JSON.parse(String(unit.content))
      content.passages = [...content.passages, { label: 'Audio', text: clip.url }]
      db.prepare('UPDATE units SET content=? WHERE run_id=? AND paper=? AND part=?').run(JSON.stringify(content), run.id, unit.paper, unit.part)
      return { id: run.id as string, clip: clip.url.split('/').at(-1)! }
    }
    const library = (cookie: string, query = '') => call('GET', ['teaching', 'library'], cookie, undefined, query).then(res => res.json())

    const root = await firstLogin('root@example.test')
    const north = await academy('NORTH')
    const south = await academy('SOUTH')
    const northTeacherId = await create(north.admin, 'TEACHER', 'north-teacher@example.test')
    const northStudentId = await create(north.admin, 'STUDENT', 'north-student@example.test')
    const southTeacherId = await create(south.admin, 'TEACHER', 'south-teacher@example.test')
    const southStudentId = await create(south.admin, 'STUDENT', 'south-student@example.test')
    const southClassmateId = await create(south.admin, 'STUDENT', 'south-classmate@example.test')
    const southC1Id = await create(south.admin, 'STUDENT', 'south-c1@example.test', 'c1')
    const northTeacher = await firstLogin('north-teacher@example.test')
    const northStudent = await firstLogin('north-student@example.test')
    const southTeacher = await firstLogin('south-teacher@example.test')
    const southStudent = await firstLogin('south-student@example.test')
    const southClassmate = await firstLogin('south-classmate@example.test')
    const southGroup = await request(['groups'], south.admin, { action: 'create', name: 'Evening', level: 'B2', teacherIds: [southTeacherId], studentIds: [southStudentId, southClassmateId, southC1Id] })
    const southGroupId = (await southGroup.json()).groups[0].id as string
    assert.equal((await request(['groups'], north.admin, { action: 'create', name: 'Morning', teacherIds: [northTeacherId], studentIds: [northStudentId] })).status, 200)

    // A student of one academy generates AI material; a teacher of another academy finds it, with no authorship.
    const generated = await aiMaterial(northStudent, northStudentId, north.id, { mode: 'exam' })
    const exercise = await aiMaterial(northTeacher, northTeacherId, north.id, { mode: 'exercise', paper: 'reading', part: 2, focus: 'Private note from a teacher' })
    const items = await library(southTeacher)
    assert.equal(items.length, 2, 'existing AI material from every academy is added')
    const item = items.find((entry: { scope: { mode: string } }) => entry.scope.mode === 'exam')
    assert.ok(item)
    for (const field of ['author', 'academy', 'mine', 'authorId', 'academyId', 'originRunId']) assert.equal(field in item, false, field + ' is never shared')
    assert.equal(JSON.stringify(items).includes('Private note'), false, 'what a person typed is never shared')
    assert.equal(JSON.stringify(items).includes(generated.id), false, 'the original exam is not revealed')
    assert.equal(item.parts.length, db.prepare('SELECT COUNT(*) AS n FROM units WHERE run_id=?').get(generated.id)?.n)
    assert.deepEqual(await library(northTeacher).then(list => list.map((entry: { id: string }) => entry.id).sort()), items.map((entry: { id: string }) => entry.id).sort(), 'every teacher sees the same library')
    assert.equal((await request(['teaching', 'library'], southStudent)).status, 403)

    const paged = await library(southTeacher, '?page=1&q=%23' + item.number)
    assert.equal(paged.total, 1)
    assert.equal(paged.items[0].id, item.id)
    const preview = ['teaching', 'library', item.id, 'preview']
    assert.equal((await request(preview, southStudent)).status, 403)
    const samples = await (await request(preview, southTeacher)).json()
    assert.equal(samples.length, item.parts.length)
    assert.ok(samples[0].excerpt)
    assert.ok(!JSON.stringify(samples).includes('"key":'))

    // Filters by level, type and part.
    assert.equal((await library(southTeacher, '?kind=exercise')).length, 1)
    assert.equal((await library(southTeacher, '?kind=exam')).length, 1)
    assert.equal((await library(southTeacher, '?level=c1')).length, 0)
    assert.equal((await library(southTeacher, '?paper=reading&part=2')).length, 2, 'a part is found inside full exams too')
    assert.equal((await library(southTeacher, '?paper=listening&kind=exercise')).length, 0)

    // Syncing again adds nothing, and a teacher's own copy never enters the library twice.
    assert.equal((await library(southTeacher)).length, 2)
    const mine = await request(['teaching', 'library', item.id, 'copy'], southTeacher, { mode: 'paper', paper: 'listening' })
    assert.equal(mine.status, 201)
    assert.equal((await library(southTeacher)).length, 2)
    const mineRun = await request(['runs', (await mine.json()).runId], southTeacher).then(res => res.json())
    assert.equal(mineRun.run.scope.paper, 'listening')

    // Closed by default: a student sees nothing until a teacher opens it.
    assert.deepEqual(await request(['teaching', 'assigned'], southStudent).then(res => res.json()), [])
    assert.equal((await request(['teaching', 'assigned'], southTeacher)).status, 403, 'only students start material')
    const outsider = await request(['teaching', 'library', 'open'], northTeacher, { libraryId: item.id, scopes: [{ mode: 'exam' }], groupId: southGroupId, title: 'Not yours' })
    assert.equal(outsider.status, 404, 'a teacher cannot open material to another teacher’s group')

    const sentEmails: Array<{ to: string[]; html: string }> = []
    process.env.RESEND_API_KEY = 'test-key'
    globalThis.fetch = (async (_url, init) => {
      sentEmails.push(...JSON.parse(String(init?.body)))
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    }) as typeof fetch

    // Opening one paper to a group: everyone in it at the material's level sees it.
    const opened = await request(['teaching', 'library', 'open'], southTeacher, { libraryId: item.id, scopes: [{ mode: 'paper', paper: 'reading' }], groupId: southGroupId, title: 'Reading week 1', marking: 'teacher' })
    assert.equal(opened.status, 200)
    const { id: accessId, students } = await opened.json()
    assert.equal(sentEmails.length, 2, 'one private email per eligible student')
    assert.deepEqual(sentEmails.map(email => email.to[0]).sort(), ['south-classmate@example.test', 'south-student@example.test'])
    assert.ok(sentEmails.every(email => email.html.includes('Reading week 1')))
    assert.equal(students, 2, 'the C1 student is not included')
    const waiting = await request(['teaching', 'assigned'], southStudent).then(res => res.json())
    assert.equal(waiting.length, 1)
    assert.equal(waiting[0].title, 'Reading week 1')
    assert.deepEqual(await request(['teaching', 'assigned'], northStudent).then(res => res.json()), [], 'other academies see nothing')
    const c1 = await firstLogin('south-c1@example.test')
    assert.deepEqual(await request(['teaching', 'assigned'], c1).then(res => res.json()), [], 'a different level sees nothing')
    assert.ok((await request(['notifications'], southStudent).then(res => res.json())).some((note: { message: string }) => note.message.includes('Reading week 1')))

    // Starting gives the student their own copy, with their own recording, at no cost.
    const usage = db.prepare('SELECT COUNT(*) AS n FROM usage').get()?.n
    const started = await request(['teaching', 'assigned', accessId, 'start'], southStudent, {})
    assert.equal(started.status, 200)
    const { runId } = await started.json()
    assert.deepEqual(await request(['teaching', 'assigned', accessId, 'start'], southStudent, {}).then(res => res.json()), { runId }, 'starting twice gives the same copy')
    const copy = await request(['runs', runId], southStudent).then(res => res.json())
    assert.equal(copy.run.scope.paper, 'reading')
    assert.equal(copy.run.sent.title, 'Reading week 1')
    assert.equal(copy.run.sent.marking, 'teacher')
    assert.ok(copy.run.units.every((unit: { paper: string }) => unit.paper === 'reading'))
    const copiedUnit = db.prepare("SELECT content FROM units WHERE run_id=? AND content LIKE '%/api/assets/%'").get(runId)
    const copiedClip = String(copiedUnit?.content).match(/\/api\/assets\/([\da-f-]{36})/)![1]
    assert.notEqual(copiedClip, generated.clip)
    assert.equal((await request(['assets', copiedClip], southStudent)).status, 200)
    assert.equal((await request(['assets', copiedClip], southClassmate)).status, 404)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usage').get()?.n, usage, 'opening library material costs nothing')
    assert.deepEqual(await request(['teaching', 'assigned'], southStudent).then(res => res.json()), [], 'started material moves to the student’s exams')
    assert.equal((await request(['teaching'], southTeacher).then(res => res.json())).students.length, 3)
    const progress = (await request(['teaching', 'access'], southTeacher).then(res => res.json()))[0]
    assert.equal(progress.started, 1)
    assert.equal(progress.eligible, 2)
    assert.equal((await request(['teaching', 'sent'], southTeacher).then(res => res.json())).length, 0, 'library copies are not listed twice')

    // Closing hides what was not started and keeps what was.
    assert.equal((await request(['teaching', 'access', accessId], northTeacher, { open: false })).status, 404, 'only the teacher who opened it can close it')
    assert.equal((await request(['teaching', 'access', accessId], southTeacher, { open: false })).status, 200)
    assert.deepEqual(await request(['teaching', 'assigned'], southClassmate).then(res => res.json()), [])
    assert.equal((await request(['teaching', 'assigned', accessId, 'start'], southClassmate, {})).status, 404)
    assert.equal((await request(['runs', runId], southStudent)).status, 200, 'started work stays with the student')
    assert.equal((await request(['teaching', 'access', accessId], southTeacher, { open: true })).status, 200)
    assert.equal((await request(['teaching', 'assigned'], southClassmate).then(res => res.json())).length, 1, 'opening again shows it again')

    // Opening to chosen students only.
    const chosen = await request(['teaching', 'library', 'open'], southTeacher, { libraryId: item.id, scopes: [{ mode: 'exercise', paper: 'writing', part: 1 }, { mode: 'exercise', paper: 'listening', part: 1 }, { mode: 'exercise', paper: 'writing', part: 1 }], studentIds: [southClassmateId], title: 'Essay', notify: false })
    assert.equal(chosen.status, 200)
    assert.equal(sentEmails.length, 2, 'no email when notifications are disabled')
    assert.equal((await request(['teaching', 'assigned'], southStudent).then(res => res.json())).length, 0)
    assert.deepEqual((await chosen.json()).ids.length, 2, 'several parts open at once, without duplicates')
    const classmateItems = await request(['teaching', 'assigned'], southClassmate).then(res => res.json())
    assert.equal(classmateItems.length, 3)
    assert.ok(classmateItems.some((entry: { title: string }) => entry.title === 'Essay · Writing · Part 1'))
    assert.ok(classmateItems.some((entry: { title: string }) => entry.title === 'Essay · Listening · Part 1'))
    assert.equal((await request(['notifications'], southClassmate).then(res => res.json())).filter((note: { message: string }) => note.message.includes('Essay')).length, 0, 'no message when the teacher chose not to notify')
    assert.equal((await request(['teaching', 'library', 'open'], southTeacher, { libraryId: item.id, scopes: [{ mode: 'exam' }], studentIds: [northStudentId], title: 'x' })).status, 404)
    assert.equal((await request(['teaching', 'library', 'open'], southTeacher, { libraryId: item.id, scopes: [{ mode: 'exam' }], studentIds: [southC1Id], title: 'x' })).status, 409)

    globalThis.fetch = (async () => new Response(null, { status: 500 })) as typeof fetch
    const failedMail = await request(['teaching', 'library', 'open'], southTeacher, { libraryId: item.id, scopes: [{ mode: 'paper', paper: 'reading' }], studentIds: [southClassmateId], title: 'Email failure' })
    assert.equal(failedMail.status, 200)
    assert.equal((await failedMail.json()).emailFailed, 1, 'email failure is reported without rolling back the assignment')
    assert.ok((await request(['teaching', 'assigned'], southClassmate).then(res => res.json())).some((entry: { title: string }) => entry.title === 'Email failure'))

    // Deleting the original exam and its author leaves the library unchanged, with its recordings.
    const libraryClip = String(db.prepare("SELECT content FROM library_units WHERE content LIKE '%/api/assets/%' LIMIT 1").get()?.content).match(/\/api\/assets\/([\da-f-]{36})/)![1]
    assert.equal((await call('DELETE', ['runs', generated.id], northStudent)).status, 200)
    assert.equal((await request(['accounts'], north.admin, { action: 'status', userId: northStudentId, active: false })).status, 200)
    assert.equal((await request(['accounts'], north.admin, { action: 'delete', userId: northStudentId })).status, 200)
    assert.equal((await library(southTeacher)).length, 2, 'the library keeps material after its author is deleted')
    assert.ok(existsSync(join(directory, 'media', libraryClip)), 'library recordings stay')
    const later = await request(['teaching', 'library', item.id, 'copy'], southTeacher, { mode: 'exam' })
    assert.equal(later.status, 201, 'the material can still be used')
    void exercise

    // A teacher can stop a group's students from creating new AI material. The demo stays available.
    assert.equal((await request(['studio-status'], southStudent).then(res => res.json())).canGenerate, true)
    assert.equal((await request(['teaching', 'groups', southGroupId, 'generation'], northTeacher, { allowed: false })).status, 404)
    assert.equal((await request(['teaching', 'groups', southGroupId, 'generation'], southStudent, { allowed: true })).status, 403)
    assert.equal((await request(['teaching', 'groups', southGroupId, 'generation'], southTeacher, { allowed: false })).status, 200)
    assert.equal((await request(['teaching'], southTeacher).then(res => res.json())).groups[0].studentGeneration, false)
    assert.equal((await request(['studio-status'], southStudent).then(res => res.json())).canGenerate, false)
    const blocked = await request(['runs'], southStudent, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'ai' })
    assert.equal(blocked.status, 403)
    assert.match((await blocked.json()).error, /profesor/)
    assert.equal((await request(['runs'], southStudent, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo' })).status, 201)
    assert.equal((await request(['studio-status'], southTeacher).then(res => res.json())).canGenerate, true, 'teachers are not affected')
    assert.equal((await request(['studio-status'], northTeacher).then(res => res.json())).canGenerate, true)
    assert.equal((await request(['teaching', 'groups', southGroupId, 'generation'], southTeacher, { allowed: true })).status, 200)
    assert.equal((await request(['studio-status'], southStudent).then(res => res.json())).canGenerate, true)

    // Deleting a group closes what was opened to it.
    assert.equal((await request(['groups'], south.admin, { action: 'delete', groupId: southGroupId })).status, 200)
    assert.deepEqual(await request(['teaching', 'assigned'], southClassmate).then(res => res.json()), [])
  } finally {
    globalThis.fetch = originalFetch
    if (previousResendKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = previousResendKey
    db.close(); rmSync(directory, { recursive: true, force: true }) }
})

