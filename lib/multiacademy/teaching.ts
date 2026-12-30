import { randomUUID } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { all, AppError, assignMaterialNumbers, dataDir, now, one, run, transaction } from '../db'
import { aiUsable } from '../ai'
import { unitsFor, type Paper, type Scope, type Source } from '../exam'
import { levelOf, type Level } from '../levels'
import { unlinkMedia } from '../media'
import { getAttempt, getRun, listRuns } from '../runs'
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
  z.object({ action: z.literal('addMembers'), groupId: id, userIds: z.array(id).min(1).max(220) }),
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
      // Material opened to the group closes with it. Copies students already started stay theirs.
      if (one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='library_access'")) {
        run('UPDATE library_access SET closed_at=COALESCE(closed_at,?) WHERE group_id=?', now(), group.id)
      }
      run('DELETE FROM group_members WHERE group_id=?', group.id)
      run('DELETE FROM academy_groups WHERE id=?', group.id)
    } else if (change.action === 'add' || change.action === 'addMembers') {
      const members = change.action === 'add' ? [change.userId] : change.userIds
      for (const userId of members) {
        requireMember(group, userId)
        run('INSERT OR IGNORE INTO group_members (academy_id,group_id,user_id) VALUES (?,?,?)', group.academy_id, change.groupId, userId)
      }
    } else run('DELETE FROM group_members WHERE group_id=? AND user_id=?', group.id, change.userId)
    run("INSERT INTO audit_logs (id,actor_id,academy_id,action,result,created_at) VALUES (?,?,?,?,'completed',?)", randomUUID(), user.id, group.academy_id, 'group_' + change.action, now())
  })
  return academyGroups(user, academyId)
}

/* ---------- Teacher workspace ---------- */

type StudentRow = { id: string; name: string; email: string; last_login_at: string | null; level: Level }

export function teacherOverview(teacher: Identity) {
  requireTeacher(teacher)
  const students = all<StudentRow>(`SELECT DISTINCT u.id, u.first_name || ' ' || u.last_name AS name, u.email, u.last_login_at, u.level
    FROM teacher_students t JOIN users u ON u.id=t.student_id WHERE t.teacher_id=? ORDER BY u.last_name, u.first_name`, teacher.id)
  const generation = one("SELECT 1 FROM pragma_table_info('academy_groups') WHERE name='student_generation'") ? 'g.student_generation' : '1'
  const groups = all<{ id: string; name: string; level: string; student_id: string | null; generation: number }>(`SELECT g.id,g.name,g.level,s.user_id AS student_id,${generation} AS generation
    FROM group_members me JOIN academy_groups g ON g.id=me.group_id AND g.active=1
    LEFT JOIN (group_members s JOIN users u ON u.id=s.user_id AND u.role='STUDENT' AND u.active=1) ON s.group_id=g.id
    WHERE me.user_id=? AND g.academy_id=? ORDER BY g.name`, teacher.id, teacher.academyId!)
  const pending = all<{ attempt_id: string; student_id: string; sent_at: string; paper: string }>(`SELECT r.attempt_id,r.student_id,r.sent_at,a.paper
    FROM teacher_reviews r JOIN attempts a ON a.id=r.attempt_id JOIN teacher_students t ON t.student_id=r.student_id AND t.teacher_id=?
    WHERE r.state='pending' ORDER BY r.sent_at`, teacher.id)
  const names = new Map(students.map(student => [student.id, student.name]))
  const memberships = Map.groupBy(groups, group => group.student_id)
  return {
    students: students.map(student => {
      const studentGroups = memberships.get(student.id) ?? []
      return {
        id: student.id, name: student.name, email: student.email, lastLoginAt: student.last_login_at, level: student.level,
        groups: studentGroups.map(group => group.name), groupIds: studentGroups.map(group => group.id),
        pendingReviews: pending.filter(item => item.student_id === student.id).length,
      }
    }),
    groups: [...new Map(groups.map(group => [group.id, { id: group.id, name: group.name, level: group.level, studentGeneration: Boolean(group.generation) }])).values()],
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
  runId: id, groupId: id.optional(), studentIds: z.array(id).min(1).max(200), title: z.string().trim().min(1).max(120),
  dueAt: z.iso.date().nullable().default(null), marking: z.enum(['auto', 'teacher']).default('auto'),
})

const mediaFolder = () => resolve(dataDir, 'media')
const assetPattern = /\/api\/assets\/([\da-f-]{36})/gi

/** An exam made by any active teacher of the academy, as a teacher may reuse it: only finished originals, never a student's copy. */
const sharedExam = `FROM runs r JOIN run_ownership o ON o.run_id=r.id
  JOIN users u ON u.id=o.user_id AND u.role='TEACHER' AND u.active=1 AND u.academy_id=o.academy_id
  WHERE o.academy_id=? AND r.id NOT IN (SELECT run_id FROM sent_exams) AND r.id NOT IN (SELECT run_id FROM material_links)
  AND EXISTS (SELECT 1 FROM units x WHERE x.run_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM units x WHERE x.run_id=r.id AND (x.state<>'ready' OR x.content IS NULL))`
const unitCount = '(SELECT COUNT(*) FROM units x WHERE x.run_id=r.id) AS unit_count'
const completeExam = (row: { scope: string; level: Level; unit_count: number }) =>
  row.unit_count === unitsFor(JSON.parse(row.scope) as Scope, row.level).length

/** Sends a copy of an exam from the academy straight to chosen students. The shared library (library-access.ts) is the usual way. */
export async function sendExam(teacher: Identity, raw: unknown) {
  requireTeacher(teacher)
  const input = sendInput.parse(raw)
  const academyId = teacher.academyId!
  const students = [...new Set(input.studentIds)]
  const validate = () => {
    requireTeacher(teacher)
    const original = one<{ id: string; source: Source; scope: string; level: Level; author_id: string; unit_count: number }>(
      `SELECT r.id,r.source,r.scope,r.level,o.user_id AS author_id,${unitCount} ${sharedExam} AND r.id=?`, academyId, input.runId)
    if (!original || !completeExam(original)) throw new AppError(404, 'Finished exam not found.')
    for (const studentId of students) {
      if (!teaches(teacher.id, studentId)) throw new AppError(404, 'One of the students is not in your groups.')
      if (input.groupId && !one(`SELECT 1 FROM academy_groups g
        JOIN group_members t ON t.group_id=g.id AND t.user_id=?
        JOIN group_members s ON s.group_id=g.id AND s.user_id=?
        WHERE g.id=? AND g.academy_id=? AND g.active=1`, teacher.id, studentId, input.groupId, academyId)) {
        throw new AppError(404, 'One of the students is not in the selected group.')
      }
      if (!one('SELECT 1 FROM users WHERE id=? AND level=?', studentId, original.level)) {
        throw new AppError(409, 'Choose students who practise ' + levelOf(original.level).exam + ' to send this exam.')
      }
    }
    return original
  }
  const original = validate()
  const units = all<{ paper: Paper; part: number; content: string }>('SELECT paper,part,content FROM units WHERE run_id=? ORDER BY rowid', original.id)
  const assetIds = new Set(units.flatMap(unit => [...unit.content.matchAll(assetPattern)].map(match => match[1])))
  const assets = [...assetIds].map(assetId => {
    const info = one<{ id: string; mime: string; duration: number; segments: string }>(`SELECT m.id,m.mime,m.duration,m.segments
      FROM media m JOIN personal_media o ON o.media_id=m.id WHERE m.id=? AND o.user_id=? AND o.academy_id=?`, assetId, original.author_id, academyId)
    if (!info) throw new AppError(409, 'A recording or image for this exam is unavailable.')
    return info
  })
  const recipients = students.map(studentId => ({ studentId, runId: randomUUID(), copies: new Map(assets.map(asset => [asset.id, randomUUID()])) }))
  try {
    if (assets.length) {
      await mkdir(mediaFolder(), { recursive: true })
      for (const { copies } of recipients) {
        for (const [assetId, copy] of copies) {
          await copyFile(resolve(mediaFolder(), assetId), resolve(mediaFolder(), copy))
            .catch(() => { throw new AppError(409, 'A recording or image for this exam could not be copied.') })
        }
      }
    }
    transaction(() => {
      validate()
      const teacherName = personName(teacher.id)
      for (const { studentId, runId, copies } of recipients) {
        withPractice({ userId: studentId, academyId }, () => {
          for (const asset of assets) run('INSERT INTO media (id,mime,owner,duration,segments) VALUES (?,?,NULL,?,?)', copies.get(asset.id)!, asset.mime, asset.duration, asset.segments)
          run('INSERT INTO runs (id,source,scope,created_at,level) VALUES (?,?,?,?,?)', runId, original.source, original.scope, now(), original.level)
          for (const unit of units) {
            const content = unit.content.replace(assetPattern, (_, assetId: string) => '/api/assets/' + copies.get(assetId)!)
            run("INSERT INTO units (run_id,paper,part,state,content) VALUES (?,?,?,'ready',?)", runId, unit.paper, unit.part, content)
          }
          run('INSERT INTO sent_exams (id,academy_id,student_id,teacher_id,teacher_name,run_id,title,due_at,sent_at,policy) VALUES (?,?,?,?,?,?,?,?,?,?)',
            randomUUID(), academyId, studentId, teacher.id, teacherName, runId, input.title, input.dueAt, now(), input.marking)
          notify([studentId], teacherName + ' sent you "' + input.title + '".', '?view=run&id=' + runId)
        })
      }
      assignMaterialNumbers()
    })
  } catch (error) {
    await unlinkMedia(recipients.flatMap(({ copies }) => [...copies.values()]))
    throw error
  }
  return { sent: students.length }
}

export function sentList(teacher: Identity) {
  requireTeacher(teacher)
  // Copies started from the library appear with what the teacher opened, not here.
  const library = one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='library_copies'") ? ' AND run_id NOT IN (SELECT run_id FROM library_copies)' : ''
  return all<{ id: string; student_id: string; title: string; sent_at: string; due_at: string | null; run_id: string; policy: string }>(
    'SELECT id,student_id,title,sent_at,due_at,run_id,policy FROM sent_exams WHERE teacher_id=?' + library + ' ORDER BY sent_at DESC LIMIT 200', teacher.id,
  ).map(row => {
    const attempts = all<{ paper: string; state: string }>('SELECT paper,state FROM attempts WHERE run_id=?', row.run_id)
    return { id: row.id, student: personName(row.student_id), title: row.title, sentAt: row.sent_at, dueAt: row.due_at, marking: row.policy,
      started: attempts.length, marked: attempts.filter(item => item.state === 'graded').length }
  })
}

export const markInput = z.union([
  z.object({ mode: z.literal('ai') }),
  z.object({ mode: z.literal('manual'), parts: z.array(z.object({
    part: z.number().int().min(0).max(2), points: z.number().int().min(0).max(75).nullable(), summary: z.string().max(1500),
    strengths: z.array(z.string().max(400)).max(6).optional(), priority: z.string().max(800).optional(), exercise: z.string().max(800).optional(),
    criteria: z.array(z.object({ name: z.string().max(60), score: z.number().min(0).max(5).nullable(), comment: z.string().max(800).optional() })).max(6).optional(),
  })).min(1).max(5) }),
])

