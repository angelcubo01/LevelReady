import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { apiKey } from './credentials'
import { all, AppError, now, one, providerFailure, run } from './db'
import { localModel, jobIds, jobs, readSpec, type Catalogue, type Choices, type Job, type ModelCard } from './catalogue'
import reference from './reference-models.json'
import { practiceContext, withPractice } from './multiacademy/practice-context'

export function localVoicesInstalled() {
  return existsSync('tools/voices/node_modules/kokoro-js/voices/bf_emma.bin')
}

const defaults: Choices = {
  text: process.env.OPENAI_TEXT_MODEL || 'gpt-6-luna',
  reviewer: process.env.OPENAI_REVIEW_MODEL || 'gpt-6.1-terra',
  realtime: process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1-mini',
  synthesis: process.env.OPENAI_SYNTHESIS_MODEL || process.env.OPENAI_REALTIME_MODEL || (localVoicesInstalled() ? localModel : 'gpt-realtime-2.1-mini'),
  transcription: process.env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe',
  audioReview: process.env.OPENAI_AUDIO_REVIEW_MODEL || 'gpt-6.3-astra',
  images: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare',
}
const baseline = reference as ModelCard[]
const baseId = (id: string) => id.replace(/-\d{4}-\d{2}-\d{2}$/, '')
function setting<T>(key: string, fallback: T): T {
  const record = one<{value:string}>('SELECT value FROM settings WHERE key = ?', key)
  return record ? JSON.parse(record.value) : fallback
}
function persist(key: string, value: unknown) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value))
}
/** Platform-wide choices, used by every academy unless it overrides a task. */
export function platformModels(): Choices { return { ...defaults, ...setting<Partial<Choices>>('model-choices', {}) } }

/** Tasks an academy has set for itself. Missing tasks follow the platform choices. */
export function academyModelOverrides(academyId: string): Partial<Choices> {
  const row = one<{ settings_json: string }>('SELECT settings_json FROM academy_settings WHERE academy_id=?', academyId)
  const models = row ? (JSON.parse(row.settings_json) as { models?: Partial<Choices> }).models : undefined
  return Object.fromEntries(jobIds.filter(role => typeof models?.[role] === 'string').map(role => [role, models![role]]))
}

export function selectedModels(): Choices {
  const scope = practiceContext()
  if (!scope || scope.academyId === 'personal-workspace') return platformModels()
  return { ...platformModels(), ...academyModelOverrides(scope.academyId) }
}

/** Every model the platform knows: the reference list plus each refreshed list. */
function knownCards() {
  const cards = new Map(baseline.map(card => [card.id, card]))
  for (const card of setting<Snapshot | null>('model-list', null)?.cards ?? []) cards.set(card.id, card)
  return [...cards.values()]
}

function validChoice(role: Job, id: string) {
  if (role === 'synthesis' && id === localModel) return localVoicesInstalled()
  return knownCards().some(card => card.id === id && card.jobs.includes(role))
}

/** Model settings as the platform administrator sees them: platform choices and each academy's overrides. */
export function adminModels() {
  const academies = all<{ id: string; name: string }>("SELECT id,name FROM academies WHERE id<>'personal-workspace' ORDER BY name")
  return {
    jobs, defaults, localVoices: localVoicesInstalled(), cards: knownCards(), refreshed: setting<Snapshot | null>('model-list', null)?.refreshed ?? null,
    platform: platformModels(),
    academies: academies.map(item => ({ id: item.id, name: item.name, overrides: academyModelOverrides(item.id) })),
  }
}

/** Saves platform choices (academyId null) or an academy's overrides. A null model removes the override. */
export function setAdminModels(academyId: string | null, changes: Partial<Record<Job, string | null>>) {
  for (const role of jobIds) {
    const id = changes[role]
    if (id && !validChoice(role, id)) throw new AppError(400, 'This model is unavailable for ' + jobs[role] + '. Refresh the model list.')
  }
  if (academyId === null) {
    const next = { ...setting<Partial<Choices>>('model-choices', {}) }
    for (const role of jobIds) {
      const id = changes[role]
      if (id === undefined) continue
      if (id === null) delete next[role]
      else next[role] = id
    }
    persist('model-choices', next)
    return adminModels()
  }
  if (!one("SELECT 1 FROM academies WHERE id=? AND id<>'personal-workspace'", academyId)) throw new AppError(404, 'Academy not found.')
  const row = one<{ settings_json: string }>('SELECT settings_json FROM academy_settings WHERE academy_id=?', academyId)
  const settings = row ? JSON.parse(row.settings_json) as { models?: Partial<Choices> } : {}
  const models: Partial<Choices> = { ...academyModelOverrides(academyId) }
  for (const role of jobIds) {
    const id = changes[role]
    if (id === undefined) continue
    if (id === null) delete models[role]
    else models[role] = id
  }
  const value = JSON.stringify({ ...settings, models })
  run(`INSERT INTO academy_settings (academy_id,settings_json) VALUES (?,?)
    ON CONFLICT(academy_id) DO UPDATE SET settings_json=excluded.settings_json`, academyId, value)
  return adminModels()
}
type Snapshot = Pick<Catalogue, 'cards' | 'refreshed' | 'available'> & { project: string }
const project = () => createHash('sha256').update(apiKey()).digest('hex')
const snapshot = () => {
  const scope = practiceContext()
  return scope && scope.academyId !== 'personal-workspace' ? null : setting<Snapshot | null>('model-list', null)
}
/** Price card for a model: an academy uses the shared refreshed list too, so new models are priced correctly. */
const priced = (id: string) => setting<Snapshot | null>('model-list', null)?.cards.find(item => item.id === id)
export function modelCard(id: string) {
  return snapshot()?.cards.find(item => item.id === id) ?? priced(id) ?? baseline.find(item => item.id === baseId(id))
}

export function catalogue(): Catalogue {
  const cache = snapshot()
  const common = { localVoices: localVoicesInstalled(), choices: selectedModels(), defaults }
  if (!cache || cache.project !== project()) return { ...common, cards: baseline, refreshed: null, available: 0 }
  return { ...common, cards: cache.cards, refreshed: cache.refreshed, available: cache.available }
}

export function chooseModels(changes: Partial<Choices>) {
  const current = catalogue()
  const choices = { ...current.choices }
  for (const role of jobIds) {
    const id = changes[role]
    if (id === undefined) continue
    if (role === 'synthesis' && id === localModel && current.localVoices) { choices[role] = id; continue }
    if (!current.cards.some(card => card.id === id && card.jobs.includes(role))) {
      throw new AppError(400, 'This model is unavailable for the selected task. Refresh the model list.')
    }
    choices[role] = id
  }
  persist('model-choices', choices)
  return catalogue()
}

type Listing = { data: { id: string; shutdown_date?: string | null; owned_by?: string }[]; has_more?: boolean; last_id?: string }
export async function listAvailable(key: string, request = fetch) {
  const ids = new Set<string>()
  const cursors = new Set<string>()
  let after = ''
  do {
    const url = new URL('https://api.openai.com/v1/models')
    if (after) url.searchParams.set('after', after)
    const response = await request(url, { headers: { Authorization: 'Bearer ' + key }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw providerFailure({ status: response.status })
    const page = await response.json() as Listing
    for (const item of page.data) {
      if (item.shutdown_date && item.shutdown_date <= now().slice(0, 10)) continue
      if (item.owned_by && !['openai', 'system', 'openai-internal'].includes(item.owned_by)) continue
      // Only public model slugs can be looked up on the documentation host.
      if (/^(?:gpt-|o[1-9]|whisper-)[a-z0-9.-]{0,80}$/.test(item.id) && !item.id.includes('..')) ids.add(item.id)
    }
    if (!page.has_more) break
    if (!page.last_id || cursors.has(page.last_id)) throw new AppError(502, 'The model list was incomplete. Please refresh again.')
    after = page.last_id
    cursors.add(after)
  } while (after)
  return [...ids]
}

export async function refreshCatalogue(request = fetch) {
  const key = apiKey()
  if (!key) throw new AppError(400, 'Add your OpenAI API key first.')
  let ids: string[]
  try { ids = await listAvailable(key, request) }
  catch (error) { throw providerFailure(error) }
  const date = now().slice(0, 10)
  // Read the shared list directly: an academy refresh runs in that academy's context, where snapshot() is empty.
  const stored = setting<Snapshot | null>('model-list', null)
  const known = [...(stored?.cards ?? []), ...baseline]
  const lookup = new Map<string, ModelCard>()
  const queue = [...new Set(ids.map(baseId))]
  const deadline = AbortSignal.timeout(25000)
  // Public model pages are fetched separately, without credentials or exam data.
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const slug = queue.shift()!
      let card: ModelCard | undefined
      try {
        if (!deadline.aborted) {
          const response = await request('https://developers.openai.com/api/docs/models/' + slug + '.md', {
            cache: 'no-store', redirect: 'error', signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
          })
          if (response.ok) card = readSpec(slug, await response.text(), date)
        }
      } catch { /* Use the last verified specification if the docs are offline. */ }
      card ??= known.find(item => baseId(item.id) === slug)
      if (card) lookup.set(slug, card)
    }
  }))
  const cards = ids.flatMap(id => {
    const card = lookup.get(baseId(id))
    return card ? [{ ...card, id }] : []
  })
  if (key !== apiKey()) throw new AppError(409, 'The API key changed. Refresh the list again.')
  if (ids.length && !cards.length) throw new AppError(502, 'No compatible model specifications could be verified. Try refreshing later.')
  const before = new Set((stored?.cards ?? []).map(card => card.id))
  persist('model-list', { project: project(), cards, available: ids.length, refreshed: now() })
  // Compatible models that were not in the previous list (the first refresh lists them all).
  const added = before.size ? cards.map(card => card.id).filter(id => !before.has(id)) : []
  return { ...catalogue(), added }
}

/** Refreshes the shared model list with an academy's API key. On the real platform there is no global key. */
export async function refreshAdminModels(academyId: string) {
  const owner = one<{ id: string }>(`SELECT id FROM users WHERE academy_id=? AND active=1 ORDER BY role='ACADEMY_ADMIN' DESC LIMIT 1`, academyId)
  if (!owner) throw new AppError(404, 'This academy has no active account to check its API key with.')
  const result = await withPractice({ userId: owner.id, academyId }, () => refreshCatalogue())
  return { ...adminModels(), added: result.added }
}
