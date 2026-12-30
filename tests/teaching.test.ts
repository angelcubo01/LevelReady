import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '../lib/multiacademy/auth'
import { initializePlatform } from '../lib/multiacademy/platform-installation'

test('groups let teachers see, send to and mark their students, and AI can be blocked per student', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'b2-teaching-'))
  process.env.B2_DATA_DIR = directory
  process.env.B2_CREDENTIAL_MASTER_KEY = 'ab'.repeat(32)
  delete process.env.OPENAI_API_KEY
  const { database } = await import('../lib/db')
  const { GET, POST, DELETE } = await import('../app/api/[...route]/route')
  const db = database()
  const password = 'Local fixture password 2026'
  const fixtureHash = await hashPassword(password)
  try {
    initializePlatform(db, 'admin@example.test', await hashPassword(password))
    const host = '127.0.0.1:3000'
    const origin = 'http://' + host
    async function call(method: 'GET' | 'POST' | 'DELETE', route: string[], cookie?: string, payload?: object) {
      const req = new NextRequest(origin + '/api/' + route.join('/'), {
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
      const temporary = await login(email)
      const next = password + ' new'
      assert.equal((await request(['workspace-session', 'change-password'], temporary, { currentPassword: password, newPassword: next })).status, 200)
      return login(email, next)
    }
    const idOf = (email: string) => db.prepare('SELECT id FROM users WHERE email=?').get(email)?.id as string
    async function create(admin: string, role: string, email: string, level = 'b2') {
      const res = await request(['accounts'], admin, { action: 'create', firstName: role, lastName: email.split('@')[0], role, email, level })
      assert.equal(res.status, 200, email)
      db.prepare('UPDATE users SET password_hash=? WHERE email=?').run(fixtureHash, email)
      return idOf(email)
    }

    const root = await firstLogin('admin@example.test')
    const made = await request(['platform'], root, {
      action: 'create', code: 'TEACH', name: 'Teach Academy', contactEmail: 'owner@example.test', country: 'GB', phone: '', address: '', notes: '',
      monthlyBudgetCents: 500, administrator: { firstName: 'Own', lastName: 'Er', email: 'owner@example.test' },
    })
    assert.equal(made.status, 200)
    db.prepare('UPDATE users SET password_hash=? WHERE email=?').run(fixtureHash, 'owner@example.test')
    const academyId = (await made.json()).academyId as string
    const admin = await firstLogin('owner@example.test')
    const teacherId = await create(admin, 'TEACHER', 'teacher@example.test')
    const strangerId = await create(admin, 'TEACHER', 'stranger@example.test')
    const studentId = await create(admin, 'STUDENT', 'student@example.test')
    const otherId = await create(admin, 'STUDENT', 'other@example.test')
    const teacher = await firstLogin('teacher@example.test')
    const stranger = await firstLogin('stranger@example.test')
    const student = await firstLogin('student@example.test')
    const other = await firstLogin('other@example.test')

    const language = ['workspace-session', 'language']
    for (const staff of [root, admin, teacher]) {
      assert.equal((await request(language, staff, { language: 'en' })).status, 200)
      assert.equal((await request(language, staff, { language: 'es', userId: otherId })).status, 400)
    }
    assert.equal((await request(language, student, { language: 'es', userId: otherId })).status, 400)
    assert.equal((await request(language, student, { language: 'ca' })).status, 400)
    assert.equal((await request(language, student, { language: 'es' })).status, 200)
    assert.equal(db.prepare("SELECT json_extract(value,'$.language') AS language FROM user_preferences WHERE user_id=?").get(studentId)?.language, 'es')
    assert.equal(db.prepare("SELECT json_extract(value,'$.language') AS language FROM user_preferences WHERE user_id=?").get(otherId)?.language, 'es')
    assert.equal((await request(language, student, { language: 'en' })).status, 200)

    // Only administrators manage groups.
    assert.equal((await request(['groups'], teacher)).status, 403)
    assert.equal((await request(['groups'], student, { action: 'create', name: 'Mine' })).status, 403)
    const created = await request(['groups'], admin, { action: 'create', name: 'B2 Evening', level: 'B2', teacherIds: [teacherId], studentIds: [studentId] })
    assert.equal(created.status, 200)
    const groupId = (await created.json()).groups[0].id as string
    assert.equal((await request(['groups'], admin, { action: 'create', name: 'b2 evening' })).status, 409)
    assert.equal((await request(['groups'], admin, { action: 'add', groupId, userId: otherId })).status, 200)
    assert.equal((await request(['groups'], admin, { action: 'remove', groupId, userId: otherId })).status, 200)

    // A teacher sees only students who share an active group with them.
    const overview = await (await request(['teaching'], teacher)).json()
    assert.deepEqual(overview.students.map((item: { id: string }) => item.id), [studentId])
    assert.deepEqual(overview.students[0].groupIds, [groupId])
    assert.equal((await request(['teaching'], student)).status, 403)
    assert.equal((await request(['teaching', otherId, 'runs'], teacher)).status, 404)
    assert.equal((await request(['teaching', studentId, 'runs'], stranger)).status, 404)

    // Everything the student does is visible, including practice and recordings.
    const own = await request(['runs'], student, { scope: { mode: 'exam' }, source: 'demo' })
    assert.equal(own.status, 201)
    const ownRun = (await own.json()).id as string
    const library = await (await request(['teaching', studentId, 'runs'], teacher)).json()
    assert.equal(library.runs.length, 1)
    assert.equal((await request(['teaching', studentId, 'run', ownRun], teacher)).status, 200)
    assert.equal((await request(['teaching', studentId, 'run', ownRun], stranger)).status, 404)
    // A teacher can play a student's recording, and nobody else can.
    const { saveMedia } = await import('../lib/media')
    const { withPractice } = await import('../lib/multiacademy/practice-context')
    const clip = await withPractice({ userId: studentId, academyId }, () => saveMedia(Buffer.from('test only'), 'audio/wav', 1, []))
    const clipId = clip.url.split('/').at(-1)!
    assert.equal((await request(['assets', clipId], student)).status, 200)
    assert.equal((await request(['assets', clipId], teacher)).status, 404, 'no student context: the teacher has no access by id alone')
    assert.equal((await request(['teaching', studentId, 'assets', clipId], teacher)).status, 200)
    assert.equal((await request(['teaching', studentId, 'assets', clipId], stranger)).status, 404)
    assert.equal((await request(['teaching', otherId, 'assets', clipId], teacher)).status, 404)
    assert.equal((await request(['teaching', studentId, 'assets', clipId], other)).status, 403)
    // Teachers watch, they do not act: a student's attempt cannot be changed through the teacher routes.
    assert.equal((await request(['teaching', studentId, 'mark', 'nope'], teacher, { mode: 'ai' })).status, 404)

    // The teacher generates an exam in their own library and sends a copy to the student.
    const exam = await request(['runs'], teacher, { scope: { mode: 'exam' }, source: 'demo' })
    const examId = (await exam.json()).id as string
    assert.equal((await request(['teaching', 'send'], teacher, { runId: examId, studentIds: [otherId], title: 'Nope' })).status, 404)
    const anotherGroup = await request(['groups'], admin, { action: 'create', name: 'Another class', teacherIds: [teacherId], studentIds: [otherId] })
    assert.equal(anotherGroup.status, 200)
    const anotherGroupId = (await anotherGroup.json()).groups.find((group: { name: string }) => group.name === 'Another class').id
    assert.equal((await request(['teaching', 'send'], teacher, { runId: examId, groupId, studentIds: [studentId, otherId], title: 'Wrong group' })).status, 404)
    assert.equal((await request(['runs'], student).then(res => res.json())).length, 1, 'a rejected selection never sends a partial assignment')
    assert.equal((await request(['groups'], admin, { action: 'add', groupId, userId: otherId })).status, 200)
    const examAsset = await withPractice({ userId: teacherId, academyId }, () => saveMedia(Buffer.from('exam recording'), 'audio/wav', 1, []))
    const listeningUnit = db.prepare("SELECT content FROM units WHERE run_id=? AND paper='listening' AND part=1").get(examId)
    const listeningContent = JSON.parse(String(listeningUnit?.content))
    listeningContent.clips[0].media = examAsset
    db.prepare("UPDATE units SET content=? WHERE run_id=? AND paper='listening' AND part=1").run(JSON.stringify(listeningContent), examId)
    const sent = await request(['teaching', 'send'], teacher, { runId: examId, groupId, studentIds: [studentId], title: 'Week 1 test', marking: 'teacher' })
    assert.equal(sent.status, 200)
    assert.deepEqual(await sent.json(), { sent: 1 })
    assert.deepEqual(await request(['runs'], other).then(res => res.json()), [], 'an unselected classmate receives no copy')
    assert.deepEqual(await request(['notifications'], other).then(res => res.json()), [], 'an unselected classmate receives no notification')
    assert.equal((await request(['groups'], admin, { action: 'remove', groupId, userId: otherId })).status, 200)
    assert.equal((await request(['groups'], admin, { action: 'delete', groupId: anotherGroupId })).status, 200)
    const studentRuns = await (await request(['runs'], student)).json()
    const received = studentRuns.find((item: { sent?: { title: string } }) => item.sent?.title === 'Week 1 test')
    assert.ok(received, 'student receives the exam')
    assert.equal(received.sent.teacher, 'TEACHER teacher')
    const receivedUnit = db.prepare("SELECT content FROM units WHERE run_id=? AND paper='listening' AND part=1").get(received.id)
    const copiedAsset = JSON.parse(String(receivedUnit?.content)).clips[0].media.url as string
    assert.notEqual(copiedAsset, examAsset.url)
    assert.equal((await request(['assets', copiedAsset.split('/').at(-1)!], student)).status, 200)
    assert.equal((await request(['assets', copiedAsset.split('/').at(-1)!], other)).status, 404)
    assert.equal((await request(['runs', received.id], other)).status, 404)
    const alert = await (await request(['notifications'], student)).json()
    assert.ok(alert.some((item: { message: string }) => item.message.includes('Week 1 test')))
    // Deleting the teacher's original does not touch the student's copy.
    assert.equal((await call('DELETE', ['runs', examId], teacher)).status, 200)
    assert.equal((await request(['runs', received.id], student)).status, 200)

    // Writing sent to a teacher waits for them, with sample feedback in the meantime.
    const begun = await request(['runs', received.id, 'start'], student, { paper: 'writing', timed: false })
    const attemptId = (await begun.json()).id as string
    assert.equal((await (await request(['attempts', attemptId], student)).json()).sendsToTeacher, true)
    const submitted = await request(['attempts', attemptId, 'submit'], student, { answers: { 'writing-1-selected': 'x' }, marked: [] })
    assert.equal(submitted.status, 200)
    for (let i = 0; i < 40; i++) {
      if ((await (await request(['attempts', attemptId], student)).json()).state === 'graded') break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    const waiting = await (await request(['attempts', attemptId], student)).json()
    assert.equal(waiting.state, 'graded')
    assert.equal(waiting.review.state, 'pending')
    assert.equal(waiting.report.sample, true)
    const queue = await (await request(['teaching'], teacher)).json()
    assert.equal(queue.reviews.length, 1)
    assert.equal(queue.students[0].pendingReviews, 1)
    assert.equal((await request(['teaching', studentId, 'attempt', attemptId], stranger)).status, 404)
    assert.equal((await request(['teaching', studentId, 'mark', attemptId], other, { mode: 'ai' })).status, 403)
    assert.equal((await request(['teaching', studentId, 'mark', attemptId], stranger, { mode: 'ai' })).status, 404)

    // No AI is configured, so the teacher marks by hand.
    assert.equal((await request(['teaching', studentId, 'mark', attemptId], teacher, { mode: 'ai' })).status, 403)
    const marked = await request(['teaching', studentId, 'mark', attemptId], teacher, {
      mode: 'manual', parts: [{ part: 1, points: 14, summary: 'Good structure.', strengths: ['Clear opening'], priority: 'Add examples.' }],
    })
    assert.equal(marked.status, 200)
    const result = await (await request(['attempts', attemptId], student)).json()
    assert.equal(result.review.state, 'reviewed')
    assert.equal(result.report.sample, undefined)
    assert.equal(result.report.parts.find((part: { part: number }) => part.part === 1).points, 14)
    assert.equal(result.report.reviewer, 'TEACHER teacher')
    const note = await (await request(['notifications'], student)).json()
    assert.ok(note.some((item: { message: string }) => item.message.includes('marked your writing')))
    assert.equal((await request(['teaching', studentId, 'mark', attemptId], teacher, { mode: 'manual', parts: [{ part: 1, points: 99, summary: 'x' }] })).status, 400)

    // A deactivated teacher loses access at once, and a paused group hides its students.
    assert.equal((await request(['groups'], admin, { action: 'status', groupId, active: false })).status, 200)
    assert.equal((await request(['teaching', studentId, 'runs'], teacher)).status, 404)
    assert.equal((await request(['teaching', studentId, 'assets', clipId], teacher)).status, 404)
    assert.equal((await request(['groups'], admin, { action: 'status', groupId, active: true })).status, 200)
    assert.equal((await request(['teaching', studentId, 'runs'], teacher)).status, 200)
    assert.equal((await request(['accounts'], admin, { action: 'status', userId: teacherId, active: false })).status, 200)
    assert.equal((await request(['teaching'], teacher)).status, 401, 'sessions end when a teacher is deactivated')
    assert.equal((await request(['accounts'], admin, { action: 'status', userId: teacherId, active: true })).status, 200)
    const returning = await login('teacher@example.test', password + ' new')
    assert.equal((await request(['teaching', studentId, 'runs'], returning)).status, 200)

    // Administrators can block AI for one person without touching anyone else.
    assert.equal((await request(['accounts'], returning, { action: 'ai', userId: studentId, blocked: true })).status, 403)
    assert.equal((await request(['accounts'], admin, { action: 'ai', userId: studentId, blocked: true })).status, 200)
    assert.equal(db.prepare('SELECT ai_blocked FROM users WHERE id=?').get(studentId)?.ai_blocked, 1)
    assert.equal(db.prepare('SELECT ai_blocked FROM users WHERE id=?').get(otherId)?.ai_blocked, 0)

    // A teacher chooses the level of each exam. A student cannot: they practise the level their academy gave them.
    const levelOf = (runId: string) => db.prepare('SELECT level FROM runs WHERE id=?').get(runId)?.level
    const c1Request = await request(['runs'], returning, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo', level: 'c1' })
    const asC1 = await c1Request.json()
    assert.equal(c1Request.status, 201, JSON.stringify(asC1))
    assert.equal(levelOf(asC1.id), 'c1', 'a teacher picks the level per exam')
    const asDefault = await request(['runs'], returning, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo' }).then(res => res.json())
    assert.equal(levelOf(asDefault.id), 'b2', 'without a choice the teacher’s own level applies')
    const studentTries = await request(['runs'], other, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo', level: 'c1' }).then(res => res.json())
    assert.equal(levelOf(studentTries.id), 'b2', 'a student cannot choose another level')
    assert.equal((await request(['runs'], returning, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo', level: 'a1' })).status, 400, 'unknown levels are refused')
    for (const [level, readingParts, minutes] of [['b1', 6, 45], ['b2', 7, 75], ['c1', 8, 90]] as const) {
      const created = await request(['runs'], returning, { scope: { mode: 'exam' }, source: 'demo', level })
      assert.equal(created.status, 201)
      const exam = await created.json()
      assert.equal(exam.level, level)
      assert.equal(exam.units.filter((unit: { paper: string }) => unit.paper === 'reading').length, readingParts)
      assert.ok(exam.units.every((unit: { state: string }) => unit.state === 'ready'))
      if (level === 'c1') {
        const title = 'Complete C1 exam'
        assert.equal((await request(['teaching', 'send'], returning, { runId: exam.id, groupId, studentIds: [studentId], title })).status, 409)
        assert.equal((await request(['accounts'], admin, { action: 'level', userId: studentId, level })).status, 200)
        assert.equal((await request(['teaching', 'send'], returning, { runId: exam.id, groupId, studentIds: [studentId], title })).status, 200)
        const visible = await request(['runs'], student).then(res => res.json())
        assert.ok(visible.every((item: { level: string }) => item.level === 'c1'))
        const copy = visible.find((item: { sent?: { title: string } }) => item.sent?.title === title)
        assert.equal(copy.level, 'c1')
        assert.equal(copy.units.length, exam.units.length)
        const started = await request(['runs', copy.id, 'start'], student, { paper: 'reading', timed: true })
        assert.equal(started.status, 200)
        const attempt = await started.json()
        assert.equal(attempt.units.at(-1).part, readingParts)
        assert.equal(attempt.endsAt - attempt.startedAt, minutes * 60_000)
        const alerts = await request(['notifications'], student).then(res => res.json())
        assert.equal(alerts.length, 1, 'only notifications from the current level are shown')
        assert.ok(alerts[0].message.includes(title))
        assert.equal((await request(['accounts'], admin, { action: 'level', userId: studentId, level: 'b2' })).status, 200)
        assert.equal((await request(['runs', copy.id], student)).status, 404)
        assert.equal((await request(['teaching', studentId, 'run', copy.id], returning)).status, 200, 'teachers retain the previous work in the student library')
      }
    }
    const readingPart8 = { scope: { mode: 'exercise', paper: 'reading', part: 8 }, source: 'demo' }
    assert.equal((await request(['runs'], returning, { ...readingPart8, level: 'c1' })).status, 201)
    assert.equal((await request(['runs'], returning, { ...readingPart8, level: 'b1' })).status, 400)

    // Exams made by one teacher can be sent by a colleague in the same academy, with no new generation.
    const shared = await request(['runs'], returning, { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo', level: 'c1' }).then(res => res.json())
    assert.deepEqual(await request(['teaching', 'library'], stranger).then(res => res.json()), [], 'demo material is not added to the shared library')
    assert.equal((await request(['teaching', 'library'], student)).status, 403, 'students have no access to the library')
    const unitsBefore = db.prepare('SELECT COUNT(*) AS n FROM units').get()?.n as number
    const usageBefore = db.prepare('SELECT COUNT(*) AS n FROM usage').get()?.n as number
    assert.equal((await request(['teaching', 'send'], stranger, { runId: shared.id, studentIds: [studentId], title: 'Borrowed' })).status, 404, 'a teacher can only send to their own students')
    const strangerStudentId = await create(admin, 'STUDENT', 'strangers-student@example.test', 'c1')
    db.prepare('INSERT INTO group_members (academy_id,group_id,user_id) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM group_members WHERE group_id=? AND user_id=?)').run(academyId, groupId, strangerId, groupId, strangerId)
    const ownGroup = await request(['groups'], admin, { action: 'create', name: 'Stranger class', level: 'C1', teacherIds: [strangerId], studentIds: [strangerStudentId] })
    assert.equal(ownGroup.status, 200)
    const borrowed = await request(['teaching', 'send'], stranger, { runId: shared.id, studentIds: [strangerStudentId], title: 'From a colleague' })
    assert.equal(borrowed.status, 200, 'a colleague’s exam can be sent without regenerating it')
    const strangerStudent = await firstLogin('strangers-student@example.test')
    const delivered = (await request(['runs'], strangerStudent).then(res => res.json())).find((item: { sent?: { title: string } }) => item.sent?.title === 'From a colleague')
    assert.ok(delivered, 'the student receives it')
    assert.equal(levelOf(delivered.id), 'c1', 'the copy keeps the exam’s level')
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usage').get()?.n, usageBefore, 'sending a shared exam costs nothing')
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM units').get()?.n, unitsBefore + 1, 'only the student’s copy is added')
    assert.equal((await request(['teaching', 'send'], stranger, { runId: delivered.id, studentIds: [strangerStudentId], title: 'Again' })).status, 404, 'a copy sent to a student is not shared further')

    // Administrators can limit one person to single parts. Nobody can lift the limit for themselves.
    const fullExam = { scope: { mode: 'exam' }, source: 'demo' }
    const onePart = { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo' }
    assert.equal((await request(['accounts'], student, { action: 'parts-only', userId: studentId, partsOnly: false })).status, 403, 'a student cannot manage accounts')
    assert.equal((await request(['accounts'], returning, { action: 'parts-only', userId: studentId, partsOnly: true })).status, 403, 'a teacher cannot limit students')
    assert.equal((await request(['accounts'], admin, { action: 'parts-only', userId: studentId, partsOnly: true })).status, 200)
    assert.equal(db.prepare('SELECT parts_only FROM users WHERE id=?').get(studentId)?.parts_only, 1)
    assert.equal(db.prepare('SELECT parts_only FROM users WHERE id=?').get(otherId)?.parts_only, 0, 'only the chosen person is limited')
    assert.equal((await request(['runs'], student, fullExam)).status, 403, 'a full exam is refused on the server')
    assert.equal((await request(['runs'], student, onePart)).status, 201, 'a single part is still allowed')
    assert.equal((await request(['runs'], other, fullExam)).status, 201, 'other students keep full exams')
    const others = await request(['runs'], other, fullExam).then(res => res.json())
    assert.equal((await request(['runs', others.id, 'reuse'], student, { scope: { mode: 'exam' } })).status, 404, 'cannot copy someone else’s exam')
    const mine = await request(['runs'], student, onePart).then(res => res.json())
    assert.equal((await request(['runs', mine.id, 'reuse'], student, { scope: { mode: 'exam' } })).status, 403, 'copying a saved exam is also a full exam')
    assert.equal((await request(['studio-status'], student).then(res => res.json())).partsOnly, true, 'the screen is told to hide full exams')
    assert.equal((await request(['studio-status'], other).then(res => res.json())).partsOnly, false)
    assert.equal((await request(['accounts'], admin, { action: 'parts-only', userId: studentId, partsOnly: false })).status, 200)
    assert.equal((await request(['runs'], student, fullExam)).status, 201, 'lifting the limit restores full exams')
    assert.equal((await request(['accounts'], admin, { action: 'parts-only', userId: studentId, partsOnly: true })).status, 200)
    const outsiderAdmin = await request(['accounts'], root, { action: 'parts-only', userId: teacherId, partsOnly: true })
    assert.equal(outsiderAdmin.status, 200, 'the platform administrator can limit anyone')

    // Removing a person removes their work; their teacher's copy and the academy's spending stay intact.
    assert.equal((await request(['accounts'], admin, { action: 'status', userId: studentId, active: false })).status, 200)
    assert.equal((await request(['accounts'], admin, { action: 'delete', userId: studentId })).status, 200)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users WHERE id=?').get(studentId)?.n, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sent_exams WHERE student_id=?').get(studentId)?.n, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM teacher_reviews WHERE student_id=?').get(studentId)?.n, 0)
    assert.equal((await request(['teaching'], returning).then(res => res.json())).students.length, 0)
    void strangerId; void academyId
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }) }
})
