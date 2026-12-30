import { one, run } from '../db'
import type { StudentLocale } from '../student-locale'
import type { Identity } from './auth'

export function studentLanguage(userId: string): StudentLocale {
  const row = one<{ language: string | null }>(`SELECT json_extract(p.value, '$.language') AS language
    FROM users u LEFT JOIN user_preferences p ON p.user_id=u.id AND json_valid(p.value)
    WHERE u.id=?`, userId)
  return row?.language === 'es' ? 'es' : 'en'
}

export function setStudentLanguage(user: Identity, language: StudentLocale) {
  run(`INSERT INTO user_preferences (user_id,value) VALUES (?,json_object('language',?))
    ON CONFLICT(user_id) DO UPDATE SET value=json_set(CASE
      WHEN json_valid(value) THEN CASE WHEN json_type(value)='object' THEN value ELSE '{}' END
      ELSE '{}' END, '$.language', ?)`,
    user.id, language, language)
  return { language }
}
