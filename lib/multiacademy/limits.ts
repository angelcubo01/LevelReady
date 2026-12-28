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
