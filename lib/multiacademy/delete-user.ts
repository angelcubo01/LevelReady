import { all, AppError, one, run } from '../db'
import { openingVoice } from '../voice'
import { withPractice } from './practice-context'

export type RemovableUser = { id: string; academy_id: string; email: string }

/** Teaching features are still being added, so only touch tables that exist in this database. */
const hasTable = (name: string) => Boolean(one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?", name))

/**
 * Deletes a person and everything they own: exams, attempts, recordings, notifications and quotas.
 * Spending records stay, so an academy's totals do not change.
 * Call inside a transaction, then cancel generation for `runIds` and delete the `files`.
 */
export function removeUserData(target: RemovableUser) {
  const id = target.id
  // Only an exam's owner may delete it, so act as the owner while removing their library.
  return withPractice({ userId: id, academyId: target.academy_id }, () => {
    const runs = 'SELECT run_id FROM run_ownership WHERE user_id=?'
    const attempts = `SELECT id FROM attempts WHERE run_id IN (${runs})`
    const runIds = all<{ run_id: string }>(runs, id).map(row => row.run_id)
    const attemptIds = all<{ id: string }>(attempts, id).map(row => row.id)
    if (one(`SELECT 1 FROM attempts WHERE state='grading' AND run_id IN (${runs})`, id) || attemptIds.some(attempt => openingVoice(attempt)) ||
        one(`SELECT 1 FROM voice_sessions WHERE status<>'closed' AND attempt_id IN (${attempts})`, id)) {
      throw new AppError(409, 'Wait for marking and live calls to finish, then try again.')
    }

    // Recordings a teacher shared with other people must stay available to them: hand each to a person who uses it.
    if (hasTable('media_shares')) {
      for (const { media_id } of all<{ media_id: string }>(`SELECT DISTINCT s.media_id FROM media_shares s
          JOIN personal_media p ON p.media_id=s.media_id WHERE p.user_id=? AND s.user_id<>?`, id, id)) {
        const heir = one<{ user_id: string; academy_id: string }>(
          'SELECT user_id, academy_id FROM media_shares WHERE media_id=? AND user_id<>? ORDER BY user_id LIMIT 1', media_id, id)!
        run('UPDATE personal_media SET user_id=?, academy_id=? WHERE media_id=?', heir.user_id, heir.academy_id, media_id)
        run('DELETE FROM media_shares WHERE media_id=? AND user_id=?', media_id, heir.user_id)
      }
      run('DELETE FROM media_shares WHERE user_id=?', id)
    }
    const files = all<{ media_id: string }>('SELECT media_id FROM personal_media WHERE user_id=?', id).map(row => row.media_id)

    run('DELETE FROM teacher_feedback WHERE student_id=? OR teacher_id=? OR assignment_id IN (SELECT id FROM assignments WHERE teacher_id=?)', id, id, id)
    run('DELETE FROM assignment_recipients WHERE student_id=? OR assignment_id IN (SELECT id FROM assignments WHERE teacher_id=?)', id, id)
    run('DELETE FROM assignments WHERE teacher_id=?', id)
    if (hasTable('teacher_reviews')) run('UPDATE teacher_reviews SET reviewed_by=NULL WHERE reviewed_by=?', id)
    if (hasTable('sent_exams')) run('UPDATE sent_exams SET teacher_id=NULL WHERE teacher_id=?', id)
    // The shared library keeps everything. Only this person's copies and openings go.
    if (hasTable('library_copies')) {
      run(`DELETE FROM library_copies WHERE run_id IN (${runs})`, id)
      run('DELETE FROM library_access_students WHERE student_id=?', id)
      run('UPDATE library_access SET teacher_id=NULL, closed_at=COALESCE(closed_at,?) WHERE teacher_id=?', new Date().toISOString(), id)
    }
    run(`DELETE FROM material_links WHERE run_id IN (${runs}) OR original_id IN (${runs})`, id, id)
    run(`DELETE FROM turns WHERE attempt_id IN (${attempts})`, id)
    run(`DELETE FROM voice_sessions WHERE attempt_id IN (${attempts})`, id)
    run(`DELETE FROM settings WHERE key IN (SELECT 'grade:' || id FROM attempts WHERE run_id IN (${runs}))`, id)
    run(`DELETE FROM attempts WHERE run_id IN (${runs})`, id)
    for (const runId of runIds) run('DELETE FROM runs WHERE id=?', runId)
    for (const file of files) run('DELETE FROM media WHERE id=?', file)
    run('DELETE FROM settings WHERE key LIKE ?', 'voice:' + id + ':%')

    run('DELETE FROM notifications WHERE user_id=?', id)
    run('UPDATE audit_logs SET actor_id=NULL WHERE actor_id=?', id)
    run('DELETE FROM budget_limits WHERE user_id=?', id)
    run('DELETE FROM exam_quotas WHERE user_id=?', id)
    run('DELETE FROM quota_usage WHERE user_id=?', id)
    run('DELETE FROM login_attempts WHERE email=?', target.email)
    run('DELETE FROM users WHERE id=?', id)
    return { runIds, files }
  })
}
