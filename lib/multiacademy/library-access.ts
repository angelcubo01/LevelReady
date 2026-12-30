import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { all, AppError, now, one, run, transaction } from '../db'
import { PAPER_IDS, unitsFor, type Paper, type Scope, type Unit } from '../exam'
import { LEVEL_IDS, levelOf, maxParts, type Level } from '../levels'
import type { Identity } from './auth'
import { captureRun, libraryItem, libraryScope, libraryUnits, materialize, syncLibrary, type LibraryRow } from './library'
import { requireFullExamAllowed } from './limits'
import { withPractice } from './practice-context'
import { notify, personName, teaches } from './relations'
import { requireTeacher } from './teaching'
import { sendAssignmentEmails } from './assignment-email'

const id = z.string().min(1).max(100)
const paperType = z.enum(PAPER_IDS as [Paper, ...Paper[]])
export const libraryScopeInput = z.object({
  mode: z.enum(['exam', 'paper', 'exercise']), paper: paperType.optional(), part: z.number().int().min(1).max(maxParts).optional(),
}).refine(scope => scope.mode === 'exam' ? !scope.paper && !scope.part : scope.mode === 'paper' ? Boolean(scope.paper) && !scope.part : Boolean(scope.paper && scope.part),
  { message: 'Select a valid paper and part.' })

export const libraryFilter = z.object({
  q: z.string().trim().max(120).default(''),
  sort: z.enum(['recent', 'oldest', 'number']).default('recent'),
  page: z.coerce.number().int().min(1).max(1000000).optional(),
  item: id.optional(),
  level: z.enum(LEVEL_IDS as [Level, ...Level[]]).optional(),
  kind: z.enum(['exam', 'paper', 'exercise']).optional(),
  paper: paperType.optional(), part: z.coerce.number().int().min(1).max(maxParts).optional(),
})

/** Material the scope selects, described without any trace of who made it. */
function describe(item: LibraryRow, parts: { paper: Paper; part: number }[], openByMe: number) {
  return { id: item.id, number: item.number, level: item.level, scope: JSON.parse(item.scope) as Scope, createdAt: item.created_at, parts, openByMe }
}

const pageSize = 24
const sorting = {
  recent: 'l.created_at DESC, l.number DESC',
  oldest: 'l.created_at ASC, l.number ASC',
  number: 'l.number ASC',
}

export function previewLibrary(teacher: Identity, libraryId: string) {
  requireTeacher(teacher)
  const item = libraryItem(libraryId)
  return libraryUnits(item, JSON.parse(item.scope)).map(row => {
    const unit = JSON.parse(row.content) as Unit
    const excerpt = unit.passages[0]?.text || unit.writing[0]?.prompt || unit.speaking?.question || unit.questions[0]?.prompt || unit.instructions
    return { paper: unit.paper, part: unit.part, title: unit.title, excerpt: excerpt.slice(0, 360) }
  })
}

/** Every finished AI exam and exercise on the platform. Teachers of every academy see the same library. */
export async function libraryPage(teacher: Identity, raw: unknown) {
  requireTeacher(teacher)
  const filter = libraryFilter.parse(raw)
  await syncLibrary()
  const search = filter.q.toLowerCase()
  const where = ` FROM library_exams l
    WHERE (? IS NULL OR l.level=?) AND (? IS NULL OR json_extract(l.scope,'$.mode')=?)
    AND (? IS NULL OR l.id=?)
    AND (? IS NULL OR EXISTS (SELECT 1 FROM library_units u WHERE u.library_id=l.id AND u.paper=? AND (? IS NULL OR u.part=?)))
    AND (?='' OR CAST(l.number AS TEXT)=? OR EXISTS (
      SELECT 1 FROM library_units u WHERE u.library_id=l.id AND instr(lower(
        coalesce(json_extract(u.content,'$.title'),'') || ' ' || coalesce(json_extract(u.content,'$.passages[0].label'),'') || ' ' ||
        coalesce(json_extract(u.content,'$.writing[0].title'),'') || ' ' || coalesce(json_extract(u.content,'$.speaking.question'),'') || ' ' ||
        coalesce(json_extract(u.content,'$.instructions'),'')
      ), ?) > 0))`
  const args = [filter.level ?? null, filter.level ?? null, filter.kind ?? null, filter.kind ?? null,
    filter.item ?? null, filter.item ?? null, filter.paper ?? null, filter.paper ?? null, filter.part ?? null, filter.part ?? null,
    search, search.replace(/^#/, ''), search]
  const total = one<{ count: number }>('SELECT count(*) AS count' + where, ...args)!.count
  const page = Math.min(filter.page ?? 1, Math.max(1, Math.ceil(total / pageSize)))
  const rows = all<LibraryRow & { title: string }>(`SELECT l.id,l.number,l.level,l.scope,l.created_at,
    (SELECT coalesce(nullif(json_extract(u.content,'$.passages[0].label'),''), json_extract(u.content,'$.writing[0].title'),
      json_extract(u.content,'$.title')) FROM library_units u WHERE u.library_id=l.id ORDER BY u.rowid LIMIT 1) AS title
    ${where} ORDER BY ${sorting[filter.sort]} LIMIT ? OFFSET ?`,
  ...args, filter.page ? pageSize : 500, (page - 1) * pageSize)
  const parts = Map.groupBy(rows.length ? all<{ library_id: string; paper: Paper; part: number }>(
    `SELECT library_id,paper,part FROM library_units WHERE library_id IN (${rows.map(() => '?').join(',')}) ORDER BY rowid`, ...rows.map(row => row.id)) : [], row => row.library_id)
  const open = new Map(all<{ library_id: string; n: number }>(`SELECT library_id,COUNT(*) AS n FROM library_access
    WHERE teacher_id=? AND closed_at IS NULL GROUP BY library_id`, teacher.id).map(row => [row.library_id, row.n]))
  const items = rows.map(row => ({
    ...describe(row, (parts.get(row.id) ?? []).map(({ paper, part }) => ({ paper, part })), open.get(row.id) ?? 0),
    title: row.title,
  }))
  return { items, total, page, pages: Math.ceil(total / pageSize) }
}

export async function libraryList(teacher: Identity, raw: unknown) {
  return (await libraryPage(teacher, raw)).items
}

/** The library item for one of the teacher's own exams, so it can be opened to students from the exam page. */
export async function libraryForRun(teacher: Identity, runId: string) {
  requireTeacher(teacher)
  const owned = one('SELECT 1 FROM run_ownership WHERE run_id=? AND user_id=? AND academy_id=?', runId, teacher.id, teacher.academyId!)
  if (!owned) throw new AppError(404, 'Exam not found.')
  const copy = one<{ library_id: string }>('SELECT library_id FROM library_copies WHERE run_id=?', runId)
  if (copy) return { id: copy.library_id }
  await captureRun(runId)
  const item = one<{ id: string }>('SELECT id FROM library_exams WHERE origin_run_id=?', runId)
  if (!item) throw new AppError(409, 'Only finished AI material is in the library.')
  return { id: item.id }
}

/** Puts a copy of library material in the teacher's own exams, to try it or print it. It costs nothing. */
export async function copyToMine(teacher: Identity, libraryId: string, raw: unknown) {
  requireTeacher(teacher)
  const scope = libraryScopeInput.parse(raw) as Scope
  const owner = { userId: teacher.id, academyId: teacher.academyId! }
  if (scope.mode === 'exam') withPractice(owner, requireFullExamAllowed)
  return { runId: await materialize(libraryId, scope, owner) }
}

export const openInput = z.object({
  libraryId: id, scopes: z.array(libraryScopeInput).min(1).max(40),
  groupId: id.optional(), studentIds: z.array(id).max(200).optional(),
  title: z.string().trim().min(1).max(120), dueAt: z.iso.date().nullable().default(null),
  marking: z.enum(['auto', 'teacher']).default('auto'), notify: z.boolean().default(true),
}).refine(input => input.groupId || input.studentIds?.length, { message: 'Choose a group or students.' })

function teacherGroup(teacher: Identity, groupId: string) {
  const group = one<{ id: string }>(`SELECT g.id FROM academy_groups g JOIN group_members me ON me.group_id=g.id AND me.user_id=?
    WHERE g.id=? AND g.academy_id=? AND g.active=1`, teacher.id, groupId, teacher.academyId!)
  if (!group) throw new AppError(404, 'Group not found.')
  return group
}

function groupStudents(groupId: string, level: Level) {
  return all<{ id: string }>(`SELECT u.id FROM group_members m JOIN users u ON u.id=m.user_id AND u.role='STUDENT' AND u.active=1 AND u.level=?
    WHERE m.group_id=?`, level, groupId).map(row => row.id)
}

const scopeName = (level: Level, scope: Scope) => {
  if (scope.mode === 'exam') return 'Full exam'
  const paper = scope.paper ? levelOf(level).papers[scope.paper] : undefined
  return paper ? paper.short + (scope.part ? ' · Part ' + scope.part : '') : 'Practice'
}

/**
 * Lets students see library material. A group sees it as a whole, including students who join later;
 * otherwise only the chosen students see it. Each student gets their own copy when they start.
 * Several papers or parts can be opened at once: each one is its own item for the student.
 */
export async function openToStudents(teacher: Identity, raw: unknown) {
  requireTeacher(teacher)
  const input = openInput.parse(raw)
  const item = libraryItem(input.libraryId)
  const scopes = [...new Map((input.scopes as Scope[]).map(scope => [JSON.stringify(libraryScope(scope)), libraryScope(scope)])).values()]
  for (const scope of scopes) libraryUnits(item, scope)
  const audience = input.studentIds?.length ? 'students' : 'group'
  const students = [...new Set(input.studentIds ?? [])]
  const result = transaction(() => {
    if (input.groupId) teacherGroup(teacher, input.groupId)
    for (const studentId of students) {
      if (!teaches(teacher.id, studentId)) throw new AppError(404, 'One of the students is not in your groups.')
      if (input.groupId && !one('SELECT 1 FROM group_members WHERE group_id=? AND user_id=?', input.groupId, studentId)) {
        throw new AppError(404, 'One of the students is not in the selected group.')
      }
      if (!one('SELECT 1 FROM users WHERE id=? AND level=?', studentId, item.level)) {
        throw new AppError(409, 'Choose students who practise ' + levelOf(item.level).exam + ' to open this material.')
      }
    }
    const teacherName = personName(teacher.id)
    const ids = scopes.map(scope => {
      const accessId = randomUUID()
      const title = scopes.length > 1 ? (input.title + ' · ' + scopeName(item.level, scope)).slice(0, 160) : input.title
      run(`INSERT INTO library_access (id,library_id,academy_id,teacher_id,teacher_name,group_id,audience,scope,title,due_at,policy,opened_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, accessId, item.id, teacher.academyId!, teacher.id, teacherName, input.groupId ?? null, audience,
      JSON.stringify(scope), title, input.dueAt, input.marking, now())
      for (const studentId of students) run('INSERT INTO library_access_students (access_id,student_id) VALUES (?,?)', accessId, studentId)
      return accessId
    })
    const recipients = audience === 'students' ? students : groupStudents(input.groupId!, item.level)
    // One message however many parts were opened.
    if (input.notify) notify(recipients, teacherName + ' sent you "' + input.title + '".', '?view=tasks')
    return { id: ids[0], ids, recipients, teacherName }
  })
  const emailFailed = input.notify ? await sendAssignmentEmails(result.recipients, {
    title: input.title, teacher: result.teacherName, dueAt: input.dueAt, assignmentId: result.id,
  }) : 0
  return { id: result.id, ids: result.ids, students: result.recipients.length, emailFailed }
}

type AccessRow = { id: string; library_id: string; number: number; level: Level; group_id: string | null; group_name: string | null; audience: 'group' | 'students'; scope: string; title: string; due_at: string | null; policy: 'auto' | 'teacher'; opened_at: string; closed_at: string | null }

/** What the teacher has opened to students, with how far the students got. */
export function accessList(teacher: Identity) {
  requireTeacher(teacher)
  const students = new Map(all<{ id: string; name: string }>(`SELECT u.id, u.first_name || ' ' || u.last_name AS name
    FROM users u JOIN teacher_students t ON t.student_id=u.id WHERE t.teacher_id=?`, teacher.id)
    .map(student => [student.id, student.name]))
  return all<AccessRow>(`SELECT a.id,a.library_id,l.number,l.level,a.group_id,g.name AS group_name,a.audience,a.scope,a.title,a.due_at,a.policy,a.opened_at,a.closed_at
    FROM library_access a JOIN library_exams l ON l.id=a.library_id LEFT JOIN academy_groups g ON g.id=a.group_id
    WHERE a.teacher_id=? ORDER BY a.closed_at IS NOT NULL, a.opened_at DESC LIMIT 300`, teacher.id).map(row => {
    const eligible = row.audience === 'students'
      ? all<{ student_id: string }>('SELECT student_id FROM library_access_students WHERE access_id=?', row.id).map(item => item.student_id)
      : row.group_id ? groupStudents(row.group_id, row.level) : []
    const papers = new Set(unitsFor(JSON.parse(row.scope) as Scope, row.level).map(unit => unit.paper)).size
    const copies = all<{ user_id: string; submitted: number; graded: number }>(`SELECT c.user_id,
      COUNT(CASE WHEN a.state <> 'active' THEN 1 END) AS submitted,
      COUNT(CASE WHEN a.state='graded' AND coalesce(r.state,'') <> 'pending' THEN 1 END) AS graded
      FROM library_copies c LEFT JOIN attempts a ON a.run_id=c.run_id
      LEFT JOIN teacher_reviews r ON a.id=r.attempt_id WHERE c.access_id=? GROUP BY c.user_id`, row.id)
    const byStudent = new Map(copies.map(copy => [copy.user_id, copy]))
    const progress = eligible.filter(id => students.has(id)).map(id => {
      const copy = byStudent.get(id)
      const state = !copy ? 'Not started' : copy.graded === papers ? 'Marked' : copy.submitted === papers ? 'Submitted' : 'In progress'
      return { id, name: students.get(id)!, state }
    })
    const marked = copies.filter(copy => copy.graded === papers).length
    return {
      id: row.id, libraryId: row.library_id, number: row.number, level: row.level, scope: JSON.parse(row.scope) as Scope,
      title: row.title, group: row.group_name, audience: row.audience, students: row.audience === 'students' ? eligible.map(personName) : [],
      progress, eligible: eligible.length, started: copies.length, marked, dueAt: row.due_at, marking: row.policy, openedAt: row.opened_at, open: !row.closed_at,
    }
  })
}

/** Closing hides material that students have not started. Work they already started stays theirs. */
export function setAccess(teacher: Identity, accessId: string, open: boolean) {
  requireTeacher(teacher)
  const changed = run(`UPDATE library_access SET closed_at=? WHERE id=? AND teacher_id=?`, open ? null : now(), accessId, teacher.id).changes
  if (!changed) throw new AppError(404, 'Not found.')
  return accessList(teacher)
}

/** A teacher of a group decides whether its students may create new AI material themselves. */
export function setGroupGeneration(teacher: Identity, groupId: string, allowed: boolean) {
  requireTeacher(teacher)
  teacherGroup(teacher, groupId)
  run('UPDATE academy_groups SET student_generation=? WHERE id=?', Number(allowed), groupId)
  run("INSERT INTO audit_logs (id,actor_id,academy_id,action,result,created_at) VALUES (?,?,?,?,'completed',?)", randomUUID(), teacher.id, teacher.academyId!,
    allowed ? 'group_generation_on' : 'group_generation_off', now())
  return { groupId, allowed }
}

/* ---------- Students ---------- */

function requireStudent(user: Identity) {
  if (user.role !== 'STUDENT' || !user.academyId) throw new AppError(403, 'Only students can use this.')
}

/** Open material the student may see: open, at their level, from a teacher who still teaches them. */
const visible = `FROM library_access a JOIN library_exams l ON l.id=a.library_id
  JOIN users me ON me.id=? AND me.role='STUDENT' AND me.active=1 AND me.level=l.level AND me.academy_id=a.academy_id
  WHERE a.closed_at IS NULL
  AND EXISTS (SELECT 1 FROM teacher_students t WHERE t.teacher_id=a.teacher_id AND t.student_id=me.id)
  AND ((a.audience='group' AND EXISTS (SELECT 1 FROM group_members m JOIN academy_groups g ON g.id=m.group_id AND g.active=1
        WHERE m.group_id=a.group_id AND m.user_id=me.id))
    OR (a.audience='students' AND EXISTS (SELECT 1 FROM library_access_students s WHERE s.access_id=a.id AND s.student_id=me.id)))`

type VisibleRow = { id: string; library_id: string; number: number; level: Level; scope: string; title: string; teacher_name: string; due_at: string | null; policy: 'auto' | 'teacher'; opened_at: string }
const visibleColumns = 'SELECT a.id,a.library_id,l.number,l.level,a.scope,a.title,a.teacher_name,a.due_at,a.policy,a.opened_at '

/** Material a teacher opened for the student that they have not started yet. */
export function assignedList(student: Identity) {
  requireStudent(student)
  return all<VisibleRow>(visibleColumns + visible + ' AND NOT EXISTS (SELECT 1 FROM library_copies c WHERE c.access_id=a.id AND c.user_id=me.id) ORDER BY a.opened_at DESC LIMIT 100', student.id)
    .map(row => ({ id: row.id, title: row.title, teacher: row.teacher_name, dueAt: row.due_at, level: row.level, scope: JSON.parse(row.scope) as Scope, openedAt: row.opened_at }))
}

/** The student starts open material: they get their own copy, which stays theirs even if the teacher closes it later. */
export async function startAssigned(student: Identity, accessId: string) {
  requireStudent(student)
  const existing = () => one<{ run_id: string }>('SELECT run_id FROM library_copies WHERE access_id=? AND user_id=?', accessId, student.id)?.run_id
  const started = existing()
  if (started) return { runId: started }
  const access = one<VisibleRow>(visibleColumns + visible + ' AND a.id=?', student.id, accessId)
  if (!access) throw new AppError(404, 'This material is not available.')
  try {
    const runId = await materialize(access.library_id, JSON.parse(access.scope) as Scope, { userId: student.id, academyId: student.academyId! }, access.id, copy => {
      if (!one(visibleColumns + visible + ' AND a.id=?', student.id, accessId)) throw new AppError(404, 'This material is not available.')
      run('INSERT INTO sent_exams (id,academy_id,student_id,teacher_id,teacher_name,run_id,title,due_at,sent_at,policy) VALUES (?,?,?,?,?,?,?,?,?,?)',
        randomUUID(), student.academyId!, student.id, one<{ teacher_id: string | null }>('SELECT teacher_id FROM library_access WHERE id=?', accessId)?.teacher_id ?? null,
        access.teacher_name, copy, access.title, access.due_at, now(), access.policy)
    })
    return { runId }
  } catch (error) {
    // Two clicks at once: the first copy wins.
    const winner = existing()
    if (winner) return { runId: winner }
    throw error
  }
}
