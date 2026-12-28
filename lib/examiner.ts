import { createHash } from 'node:crypto'
import { synthesize } from './ai'
import { one, run } from './db'
import type { Media } from './exam'
import { mediaRef } from './media'
import { selectedModels } from './models'
import { practiceContext } from './multiacademy/practice-context'

const pending = new Map<string, Promise<Media>>()

// Cache only fixed examiner scripts. Learner audio and personalised replies belong to the attempt.
export async function examinerAudio(prompt: string) {
  const owner = practiceContext()?.userId
  const namespace = owner && owner !== 'personal-workspace-owner' ? owner + ':' : ''
  const key = 'voice:' + namespace + createHash('sha256').update(selectedModels().synthesis + ':examiner-v2:' + prompt).digest('hex')
  const previous = one<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)
  let audio = pending.get(key)
  if (!audio && !previous) {
    audio = synthesize({ id: 'examiner', lines: [{ voice: 0, text: prompt }] }, undefined, undefined, 'examiner').then(media => {
      run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', key, media.url)
      return media
    }).finally(() => pending.delete(key))
    pending.set(key, audio)
  }
  return previous ? mediaRef(previous.value) : await audio!
}
