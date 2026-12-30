import { AppError, one } from '../db'
import { acting, practiceContext } from './practice-context'

/** True when an administrator limited the person acting to single parts (no full exams). */
export function partsOnly() {
  if (!practiceContext()) return false
  const id = acting()
  if (!id) return false
  return Boolean(one<{ parts_only: number }>('SELECT parts_only FROM users WHERE id=?', id)?.parts_only)
}

export function requireFullExamAllowed() {
  if (partsOnly()) throw new AppError(403, 'Your account can practise single parts, not full exams. Choose a part to practise.', 'permission')
}

/** A teacher can stop the students of a group from creating new AI material. One such group is enough. */
export function studentGenerationBlocked() {
  if (!practiceContext()) return false
  const id = acting()
  if (!id || !one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='library_exams'")) return false
  return Boolean(one(`SELECT 1 FROM users u JOIN group_members m ON m.user_id=u.id
    JOIN academy_groups g ON g.id=m.group_id AND g.active=1 AND g.student_generation=0
    WHERE u.id=? AND u.role='STUDENT' LIMIT 1`, id))
}

export function requireStudentGeneration() {
  if (studentGenerationBlocked()) throw new AppError(403, 'Your teacher has turned off creating new AI material. Use the material your teacher opens for you, or the demo.', 'permission')
}
