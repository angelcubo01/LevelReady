import { randomUUID } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { all, AppError, assignMaterialNumbers, dataDir, now, one, run, transaction } from '../db'
import { aiUsable } from '../ai'
import type { Scope, Source } from '../exam'
import { getAttempt, getRun, listRuns, materialNumber } from '../runs'
import type { Identity } from './auth'
import { withPractice, type PracticeContext } from './practice-context'
import { notify, personName, teaches } from './relations'

/** A teacher works inside a student's library with the student's ownership, but their own AI permission. */
export function teacherView<T>(teacher: Identity, studentId: string, callback: () => T) {
  requireTeacher(teacher)
  if (!teaches(teacher.id, studentId)) throw new AppError(404, 'Student not found.')
  const scope: PracticeContext = { userId: studentId, academyId: teacher.academyId!, actorId: teacher.id, readOnly: true }
  return withPractice(scope, callback)
}

/** Marking a student's work is the one thing a teacher may do inside that library. */
export function teacherAct<T>(teacher: Identity, studentId: string, callback: () => T) {
  requireTeacher(teacher)
  if (!teaches(teacher.id, studentId)) throw new AppError(404, 'Student not found.')
  return withPractice({ userId: studentId, academyId: teacher.academyId!, actorId: teacher.id }, callback)
}

export function requireTeacher(user: Identity) {
  if (user.role !== 'TEACHER' || !user.academyId || !one("SELECT 1 FROM users u JOIN academies a ON a.id=u.academy_id WHERE u.id=? AND u.active=1 AND u.role='TEACHER' AND a.active=1", user.id)) {
    throw new AppError(403, 'Only teachers can use this.')
  }
}

const id = z.string().min(1).max(100)
const groupFields = {
  name: z.string().trim().min(1).max(80), level: z.string().trim().max(40).default(''),
  academicYear: z.string().trim().max(20).default(''), description: z.string().trim().max(300).default(''),
}
export const groupChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), ...groupFields, teacherIds: z.array(id).max(20).default([]), studentIds: z.array(id).max(200).default([]) }),
  z.object({ action: z.literal('edit'), groupId: id, ...groupFields }),
  z.object({ action: z.literal('status'), groupId: id, active: z.boolean() }),
  z.object({ action: z.literal('delete'), groupId: id }),
  z.object({ action: z.literal('add'), groupId: id, userId: id }),
  z.object({ action: z.literal('remove'), groupId: id, userId: id }),
])

function manager(user: Identity) {
  if (user.role !== 'ACADEMY_ADMIN' && user.role !== 'SUPER_ADMIN') throw new AppError(403, 'Only administrators can manage groups.')
  if (!one('SELECT 1 FROM users u JOIN academies a ON a.id=u.academy_id OR u.academy_id IS NULL WHERE u.id=? AND u.active=1 LIMIT 1', user.id)) throw new AppError(403, 'This account cannot manage groups.')
}

type GroupRow = { id: string; academy_id: string; name: string; description: string; academic_year: string; level: string; active: number }

export function academyGroups(user: Identity, academyFilter?: string | null) {
  manager(user)
  const platform = user.role === 'SUPER_ADMIN'
  const academyId = platform ? academyFilter || null : user.academyId
  const groups = all<GroupRow>(`SELECT id,academy_id,name,description,academic_year,level,active FROM academy_groups
    WHERE academy_id<>'personal-workspace' AND (? IS NULL OR academy_id=?) ORDER BY name`, academyId, academyId)
  const members = all<{ group_id: string; user_id: string; role: string; name: string; active: number }>(`SELECT m.group_id,m.user_id,u.role,
    u.first_name || ' ' || u.last_name AS name,u.active FROM group_members m JOIN users u ON u.id=m.user_id
    WHERE m.group_id IN (SELECT id FROM academy_groups WHERE ? IS NULL OR academy_id=?) ORDER BY u.last_name,u.first_name`, academyId, academyId)
  return {
    groups: groups.map(group => ({
      id: group.id, academyId: group.academy_id, name: group.name, description: group.description, academicYear: group.academic_year,
      level: group.level, active: Boolean(group.active),
      teachers: members.filter(item => item.group_id === group.id && item.role === 'TEACHER').map(item => ({ id: item.user_id, name: item.name, active: Boolean(item.active) })),
      students: members.filter(item => item.group_id === group.id && item.role === 'STUDENT').map(item => ({ id: item.user_id, name: item.name, active: Boolean(item.active) })),
    })),
  }
}

function requireGroup(user: Identity, groupId: string) {
  const group = one<GroupRow>("SELECT * FROM academy_groups WHERE id=? AND academy_id<>'personal-workspace'", groupId)
  if (!group || (user.role === 'ACADEMY_ADMIN' && group.academy_id !== user.academyId)) throw new AppError(404, 'Group not found.')
  return group
}

function requireMember(group: GroupRow, userId: string) {
  const person = one<{ id: string }>("SELECT id FROM users WHERE id=? AND academy_id=? AND role IN ('TEACHER','STUDENT')", userId, group.academy_id)
  if (!person) throw new AppError(404, 'Teacher or student not found in this academy.')
}

export function changeGroup(user: Identity, raw: unknown, academyId?: string | null) {
  manager(user)
  const change = groupChange.parse(raw)
  transaction(() => {
    if (change.action === 'create') {
      const owner = user.role === 'SUPER_ADMIN' ? academyId : user.academyId
      if (!owner || owner === 'personal-workspace' || !one('SELECT 1 FROM academies WHERE id=? AND active=1', owner)) throw new AppError(404, 'Active academy not found.')
      if (one('SELECT 1 FROM academy_groups WHERE academy_id=? AND name=? COLLATE NOCASE', owner, change.name)) throw new AppError(409, 'This academy already has a group with that name.')
      const groupId = randomUUID()
      run('INSERT INTO academy_groups (id,academy_id,name,description,academic_year,level) VALUES (?,?,?,?,?,?)', groupId, owner, change.name, change.description, change.academicYear, change.level)
      for (const userId of new Set([...change.teacherIds, ...change.studentIds])) {
        requireMember({ academy_id: owner } as GroupRow, userId)
        run('INSERT INTO group_members (academy_id,group_id,user_id) VALUES (?,?,?)', owner, groupId, userId)
      }
      return
    }
    const group = requireGroup(user, change.groupId)
    if (change.action === 'edit') {
      if (one('SELECT 1 FROM academy_groups WHERE academy_id=? AND name=? COLLATE NOCASE AND id<>?', group.academy_id, change.name, group.id)) throw new AppError(409, 'This academy already has a group with that name.')
      run('UPDATE academy_groups SET name=?,description=?,academic_year=?,level=? WHERE id=?', change.name, change.description, change.academicYear, change.level, group.id)
    } else if (change.action === 'status') run('UPDATE academy_groups SET active=? WHERE id=?', Number(change.active), group.id)
    else if (change.action === 'delete') {
      run('DELETE FROM group_members WHERE group_id=?', group.id)
      run('DELETE FROM academy_groups WHERE id=?', group.id)
    } else if (change.action === 'add') {
      requireMember(group, change.userId)
      run('INSERT OR IGNORE INTO group_members (academy_id,group_id,user_id) VALUES (?,?,?)', group.academy_id, group.id, change.userId)
    } else run('DELETE FROM group_members WHERE group_id=? AND user_id=?', group.id, change.userId)
    run("INSERT INTO audit_logs (id,actor_id,academy_id,action,result,created_at) VALUES (?,?,?,?,'completed',?)", randomUUID(), user.id, group.academy_id, 'group_' + change.action, now())
  })
  return academyGroups(user, academyId)
}

/* ---------- Teacher workspace ---------- */

type StudentRow = { id: string; name: string; email: string; last_login_at: string | null }

export function teacherOverview(teacher: Identity) {
  requireTeacher(teacher)
  const students = all<StudentRow>(`SELECT DISTINCT u.id, u.first_name || ' ' || u.last_name AS name, u.email, u.last_login_at
    FROM teacher_students t JOIN users u ON u.id=t.student_id WHERE t.teacher_id=? ORDER BY u.last_name, u.first_name`, teacher.id)
  const groups = all<{ id: string; name: string; level: string; student_id: string }>(`SELECT g.id,g.name,g.level,s.user_id AS student_id
    FROM group_members me JOIN academy_groups g ON g.id=me.group_id AND g.active=1
    JOIN group_members s ON s.group_id=g.id JOIN users u ON u.id=s.user_id AND u.role='STUDENT' AND u.active=1
    WHERE me.user_id=? ORDER BY g.name`, teacher.id)
  const pending = all<{ attempt_id: string; student_id: string; sent_at: string; paper: string }>(`SELECT r.attempt_id,r.student_id,r.sent_at,a.paper
    FROM teacher_reviews r JOIN attempts a ON a.id=r.attempt_id JOIN teacher_students t ON t.student_id=r.student_id AND t.teacher_id=?
    WHERE r.state='pending' ORDER BY r.sent_at`, teacher.id)
  const names = new Map(students.map(student => [student.id, student.name]))
  return {
    students: students.map(student => ({
      id: student.id, name: student.name, email: student.email, lastLoginAt: student.last_login_at,
      groups: groups.filter(group => group.student_id === student.id).map(group => group.name),
      pendingReviews: pending.filter(item => item.student_id === student.id).length,
    })),
    groups: [...new Map(groups.map(group => [group.id, { id: group.id, name: group.name, level: group.level }])).values()],
    reviews: pending.map(item => ({ attemptId: item.attempt_id, studentId: item.student_id, student: names.get(item.student_id) ?? '', paper: item.paper, sentAt: item.sent_at })),
    aiAvailable: withPractice({ userId: teacher.id, academyId: teacher.academyId! }, aiUsable),
  }
}

/** Everything a student has done, as the teacher sees it. Read-only. */
export function studentLibrary(teacher: Identity, studentId: string) {
  return teacherView(teacher, studentId, () => {
    const runs = listRuns()
    return { student: { id: studentId, name: personName(studentId) }, runs }
  })
}

export function studentRun(teacher: Identity, studentId: string, runId: string) {
  return teacherView(teacher, studentId, () => getRun(runId))
}

export function studentAttempt(teacher: Identity, studentId: string, attemptId: string) {
  return teacherView(teacher, studentId, () => {
    const attempt = getAttempt(attemptId)
    const review = one<{ state: string }>('SELECT state FROM teacher_reviews WHERE attempt_id=?', attemptId)
    return { attempt, awaitingMarks: review?.state === 'pending' }
  })
}

/* ---------- Sending an exam ---------- */

export const sendInput = z.object({
  runId: id, studentIds: z.array(id).min(1).max(200), title: z.string().trim().min(1).max(120),
  dueAt: z.iso.date().nullable().default(null), marking: z.enum(['auto', 'teacher']).default('auto'),
})

const mediaFolder = () => resolve(dataDir, 'media')
const assetPattern = /\/api\/assets\/([\da-f-]{36})/gi

/** Give the student their own copy of every recording and image in the exam. */
async function cloneMedia(content: string[], studentId: string, academyId: string) {
  const ids = new Set(content.flatMap(text => [...text.matchAll(assetPattern)].map(match => match[1])))
  const mapping = new Map<string, string>()
  await mkdir(mediaFolder(), { recursive: true })
  for (const original of ids) {
    const info = one<{ mime: string; duration: number; segments: string }>('SELECT mime,duration,segments FROM media WHERE id=?', original)
    if (!info) continue
    const copy = randomUUID()
    await copyFile(resolve(mediaFolder(), original), resolve(mediaFolder(), copy)).catch(() => undefined)
    mapping.set(original, copy)
    run('INSERT INTO media (id,mime,owner,duration,segments) VALUES (?,?,NULL,?,?)', copy, info.mime, info.duration, info.segments)
    run('UPDATE personal_media SET user_id=?, academy_id=? WHERE media_id=?', studentId, academyId, copy)
  }
  return (text: string) => text.replace(assetPattern, (whole, found: string) => mapping.has(found) ? '/api/assets/' + mapping.get(found) : whole)
}

/** An exam made by any active teacher of the academy, as a teacher may reuse it: only finished originals, never a student's copy. */
const sharedExam = `FROM runs r JOIN run_ownership o ON o.run_id=r.id
  JOIN users u ON u.id=o.user_id AND u.role='TEACHER' AND u.active=1 AND u.academy_id=o.academy_id
  WHERE o.academy_id=? AND r.id NOT IN (SELECT run_id FROM sent_exams) AND r.id NOT IN (SELECT run_id FROM material_links)
  AND EXISTS (SELECT 1 FROM units x WHERE x.run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM units x WHERE x.run_id=r.id AND (x.state<>'ready' OR x.content IS NULL))`

/** Exams the academy's teachers already generated, so the next teacher can send one without paying to generate it again. */
export function sharedLibrary(teacher: Identity) {
  requireTeacher(teacher)
  return all<{ id: string; level: string; scope: string; source: string; created_at: string; author_id: string; author: string }>(
    `SELECT r.id,r.level,r.scope,r.source,r.created_at,u.id AS author_id,u.first_name || ' ' || u.last_name AS author ${sharedExam}
     ORDER BY r.created_at DESC LIMIT 300`, teacher.academyId!,
  ).map(row => ({
    id: row.id, level: row.level, scope: JSON.parse(row.scope) as Scope, source: row.source as Source, createdAt: row.created_at,
    author: row.author, mine: row.author_id === teacher.id, number: materialNumber(row.id),
  }))
}

export async function sendExam(teacher: Identity, raw: unknown) {
  requireTeacher(teacher)
  const input = sendInput.parse(raw)
  const students = [...new Set(input.studentIds)]
  for (const studentId of students) if (!teaches(teacher.id, studentId)) throw new AppError(404, 'One of the students is not in your groups.')
  // The exam is the teacher's own, or one a colleague in the same academy made. Both are copied, never regenerated.
  const original = one<{ id: string }>(`SELECT r.id ${sharedExam} AND r.id=?`, teacher.academyId!, input.runId)
  if (!original) throw new AppError(404, 'Exam not found.')
  const units = all<{ paper: string; part: number; content: string }>("SELECT paper,part,content FROM units WHERE run_id=? AND state='ready' AND content IS NOT NULL ORDER BY rowid", original.id)
  const source = one<{ source: Source; scope: string; level: string }>('SELECT source,scope,level FROM runs WHERE id=?', original.id)!
  const sent: string[] = []
  for (const studentId of students) {
    const clone = await cloneMedia(units.map(unit => unit.content), studentId, teacher.academyId!)
    const runId = randomUUID()
    transaction(() => {
      // The student's copy is created inside their library, so it is theirs and can be deleted like any other exam.
      withPractice({ userId: studentId, academyId: teacher.academyId! }, () => {
        run('INSERT INTO runs (id,source,scope,created_at,level) VALUES (?,?,?,?,?)', runId, source.source, source.scope, now(), source.level)
        assignMaterialNumbers()
        for (const unit of units) run("INSERT INTO units (run_id,paper,part,state,content) VALUES (?,?,?,'ready',?)", runId, unit.paper, unit.part, clone(unit.content))
        run('INSERT INTO sent_exams (id,academy_id,student_id,teacher_id,teacher_name,run_id,title,due_at,sent_at,policy) VALUES (?,?,?,?,?,?,?,?,?,?)',
          randomUUID(), teacher.academyId!, studentId, teacher.id, personName(teacher.id), runId, input.title, input.dueAt, now(), input.marking)
      })
    })
    notify([studentId], personName(teacher.id) + ' sent you "' + input.title + '".', '?view=run&id=' + runId)
    sent.push(studentId)
  }
  return { sent: sent.length }
}

export function sentList(teacher: Identity) {
  requireTeacher(teacher)
  return all<{ id: string; student_id: string; title: string; sent_at: string; due_at: string | null; run_id: string; policy: string }>(
    'SELECT id,student_id,title,sent_at,due_at,run_id,policy FROM sent_exams WHERE teacher_id=? ORDER BY sent_at DESC LIMIT 200', teacher.id,
  ).map(row => {
    const attempts = all<{ paper: string; state: string }>('SELECT paper,state FROM attempts WHERE run_id=?', row.run_id)
    return { id: row.id, student: personName(row.student_id), title: row.title, sentAt: row.sent_at, dueAt: row.due_at, marking: row.policy,
      started: attempts.length, marked: attempts.filter(item => item.state === 'graded').length }
  })
}

export const markInput = z.union([
  z.object({ mode: z.literal('ai') }),
  z.object({ mode: z.literal('manual'), parts: z.array(z.object({
    part: z.number().int().min(0).max(2), points: z.number().int().min(0).max(60).nullable(), summary: z.string().max(1500),
    strengths: z.array(z.string().max(400)).max(6).optional(), priority: z.string().max(800).optional(), exercise: z.string().max(800).optional(),
    criteria: z.array(z.object({ name: z.string().max(60), score: z.number().min(0).max(5).nullable(), comment: z.string().max(800).optional() })).max(6).optional(),
  })).min(1).max(5) }),
])

