import { all, AppError, fromJson, one, run, transaction } from './db'
import type { Scope } from './exam'
import { dropMedia } from './media'
import { cancelGeneration, getRunRow } from './runs'
import { openingVoice } from './voice'

export async function deleteExam(id: string) {
  const files = new Set<string>()
  const attemptIds: string[] = []
  const ids = transaction(() => {
    const original = getRunRow(id)
    if (fromJson<Scope>(original.scope).mode !== 'exam' || one('SELECT 1 FROM material_links WHERE run_id = ?', id)) {
      throw new AppError(400, 'Select the original full exam to delete it.')
    }
    const group = [...all<{ run_id: string }>('SELECT run_id FROM material_links WHERE original_id = ?', id).map(row => row.run_id), id]
    for (const runId of group) {
      const attempts = all<{ id: string; state: string }>('SELECT id, state FROM attempts WHERE run_id = ?', runId)
      for (const attempt of attempts) {
        attemptIds.push(attempt.id)
        if (attempt.state === 'grading' || openingVoice(attempt.id) ||
            one("SELECT 1 FROM voice_sessions WHERE attempt_id = ? AND status != 'closed'", attempt.id)) {
          throw new AppError(409, 'Finish live calls and wait for marking to complete before deleting this exam.')
        }
        for (const file of all<{ id: string }>('SELECT id FROM media WHERE owner = ? UNION SELECT media_id FROM turns WHERE attempt_id = ? AND media_id IS NOT NULL', attempt.id, attempt.id)) files.add(file.id)
        run('DELETE FROM voice_sessions WHERE attempt_id = ?', attempt.id)
        run('DELETE FROM turns WHERE attempt_id = ?', attempt.id)
        run('DELETE FROM settings WHERE key = ?', 'grade:' + attempt.id)
        run('UPDATE runs SET previous_attempt = NULL WHERE previous_attempt = ?', attempt.id)
      }
      for (const row of all<{ content: string }>('SELECT content FROM units WHERE run_id = ? AND content IS NOT NULL UNION ALL SELECT report FROM attempts WHERE run_id = ? AND report IS NOT NULL', runId, runId)) {
        for (const match of row.content.matchAll(/\/api\/assets\/([\da-f-]{36})/gi)) files.add(match[1])
      }
      run('DELETE FROM attempts WHERE run_id = ?', runId)
      run('DELETE FROM runs WHERE id = ?', runId)
    }
    // Imported copies may still refer to the same files. Keep those and cached examiner voices.
    for (const row of all<{ content: string }>("SELECT content FROM units WHERE content IS NOT NULL UNION ALL SELECT report FROM attempts WHERE report IS NOT NULL UNION ALL SELECT value FROM settings WHERE key LIKE 'voice:%'")) {
      for (const match of row.content.matchAll(/\/api\/assets\/([\da-f-]{36})/gi)) files.delete(match[1])
    }
    for (const row of all<{ media_id: string }>('SELECT media_id FROM turns WHERE media_id IS NOT NULL')) files.delete(row.media_id)
    return group
  })
  for (const runId of ids) cancelGeneration(runId)
  await Promise.all([...files].map(file => dropMedia('/api/assets/' + file)))
  return { deleted: ids, attemptIds }
}
