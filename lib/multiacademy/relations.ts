import { randomUUID } from 'node:crypto'
import { all, now, one, run } from '../db'
import type { Level } from '../levels'
import type { StudentLocale } from '../student-locale'
import { studentText } from '../student-text'

/** Active teachers who share an active group with the student. */
export function teachersOf(studentId: string) {
  return all<{ id: string; name: string }>(`SELECT DISTINCT u.id, u.first_name || ' ' || u.last_name AS name
    FROM teacher_students t JOIN users u ON u.id=t.teacher_id WHERE t.student_id=? ORDER BY name`, studentId).map(row => ({ ...row }))
}

export function teaches(teacherId: string, studentId: string) {
  return Boolean(one('SELECT 1 FROM teacher_students WHERE teacher_id=? AND student_id=?', teacherId, studentId))
}

export function personName(userId: string) {
  return one<{ name: string }>("SELECT first_name || ' ' || last_name AS name FROM users WHERE id=?", userId)?.name ?? 'Deleted user'
}

export function notify(userIds: string[], message: string, link?: string) {
  for (const userId of new Set(userIds)) {
    run('INSERT INTO notifications (id,user_id,message,created_at,link) VALUES (?,?,?,?,?)', randomUUID(), userId, message, now(), link ?? null)
  }
}

const notificationsAtLevel = `AND (link IS NULL OR (link NOT LIKE '?view=run&id=%' AND link NOT LIKE '?view=attempt&id=%') OR EXISTS (
  SELECT 1 FROM runs r JOIN run_ownership o ON o.run_id=r.id AND o.user_id=notifications.user_id WHERE r.level=? AND r.id=CASE
    WHEN link LIKE '?view=run&id=%' THEN substr(link,length('?view=run&id=')+1)
    ELSE (SELECT run_id FROM attempts WHERE id=substr(link,length('?view=attempt&id=')+1)) END
))`

function notificationText(message: string, locale: StudentLocale) {
  if (locale === 'en') return message
  const assignment = message.match(/^(.+) sent you "([\s\S]*)"\.$/)
  if (assignment) return studentText(locale, '{teacher} sent you "{title}".', { teacher: assignment[1], title: assignment[2] })
  const feedback = message.match(/^(.+) marked your (writing|speaking)\.$/)
  if (feedback) return studentText(locale, '{teacher} marked your {paper}.', {
    teacher: studentText(locale, feedback[1]), paper: studentText(locale, feedback[2] === 'writing' ? 'Writing' : 'Speaking').toLowerCase(),
  })
  return message
}

export function notifications(userId: string, level?: Level, locale: StudentLocale = 'en') {
  return all<{ id: string; message: string; created_at: string; link: string | null }>(
    `SELECT id,message,created_at,link FROM notifications WHERE user_id=? AND read_at IS NULL ${level ? notificationsAtLevel : ''} ORDER BY created_at DESC LIMIT 30`,
    userId, ...(level ? [level] : []),
  ).map(row => ({ id: row.id, message: notificationText(row.message, locale), createdAt: row.created_at, link: row.link }))
}

export function markRead(userId: string, id?: string, level?: Level) {
  run(`UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND (? IS NULL OR id=?) ${level ? notificationsAtLevel : ''}`,
    now(), userId, id ?? null, id ?? null, ...(level ? [level] : []))
}

/** Installations that never enabled accounts have none of the teaching tables. */
export const teachingEnabled = () => Boolean(one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sent_exams'"))

export function reviewInfo(attemptId: string) {
  const row = one<{ state: 'pending' | 'reviewed'; sent_at: string; reviewed_by: string | null }>(
    'SELECT state,sent_at,reviewed_by FROM teacher_reviews WHERE attempt_id=?', attemptId)
  return row ? { state: row.state, sentAt: row.sent_at, reviewer: row.reviewed_by ? personName(row.reviewed_by) : undefined } : undefined
}

export function sentInfo(runId: string) {
  const row = one<{ teacher_name: string; title: string; due_at: string | null; policy: 'auto' | 'teacher' }>(
    'SELECT teacher_name,title,due_at,policy FROM sent_exams WHERE run_id=?', runId)
  return row ? { teacher: row.teacher_name, title: row.title, dueAt: row.due_at, marking: row.policy } : undefined
}

export function sendPolicy(runId: string) {
  return one<{ policy: 'auto' | 'teacher' }>('SELECT policy FROM sent_exams WHERE run_id=?', runId)?.policy
}

/** The student's Writing or Speaking is waiting for a teacher. */
export function queueReview(attemptId: string, academyId: string, studentId: string, paper: string) {
  if (one('SELECT 1 FROM teacher_reviews WHERE attempt_id=?', attemptId)) return
  run("INSERT INTO teacher_reviews (attempt_id,academy_id,student_id,state,sent_at) VALUES (?,?,?,'pending',?)", attemptId, academyId, studentId, now())
  notify(teachersOf(studentId).map(teacher => teacher.id), personName(studentId) + ' sent ' + paper + ' for marking.', '?view=reviews')
}

/** Close a pending review once a real report replaces the sample one. */
export function completeReview(attemptId: string, studentId: string, reviewerId: string | undefined, paper: string) {
  const changed = run("UPDATE teacher_reviews SET state='reviewed',reviewed_by=?,reviewed_at=? WHERE attempt_id=? AND state='pending'",
    reviewerId ?? null, now(), attemptId).changes
  if (changed) notify([studentId], (reviewerId ? personName(reviewerId) : 'Your teacher') + ' marked your ' + paper + '.', '?view=attempt&id=' + attemptId)
}
