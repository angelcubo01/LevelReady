import { z } from 'zod'
import { AppError, now, one, run } from '../db'
import { openAIKeyPattern, openCredential, sealCredential } from './secrets'

/**
 * Platform-wide OpenAI billing: an organisation Admin key (stored encrypted) reads the real spend
 * from the Costs API. OpenAI has no endpoint for the remaining credit balance, so the administrator
 * records the credit they loaded and the balance is that amount minus the real spend since then.
 */

const keyId = 'openai-admin-key'
const settingsKey = 'openai-billing'
type Settings = { creditUsd: number | null; since: string | null }

function readSettings(): Settings {
  const row = one<{ value: string }>('SELECT value FROM settings WHERE key=?', settingsKey)
  return row ? { creditUsd: null, since: null, ...JSON.parse(row.value) } : { creditUsd: null, since: null }
}
function writeSettings(value: Settings) {
  run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', settingsKey, JSON.stringify(value))
}

function storedKey() {
  return one<{ encrypted_value: Uint8Array; last_four: string; updated_at: string }>(
    'SELECT encrypted_value,last_four,updated_at FROM api_credentials WHERE id=?', keyId)
}
function adminKey() {
  const row = storedKey()
  if (!row) return ''
  try { return openCredential(row.encrypted_value, keyId) } catch { return '' }
}

/** What the administration page may see. The key itself never leaves the server. */
export function billingStatus() {
  const row = storedKey()
  const settings = readSettings()
  return { key: row ? { lastFour: row.last_four, updatedAt: row.updated_at } : null, ...settings }
}

export function saveAdminKey(input: string | null) {
  if (input === null) {
    run('DELETE FROM api_credentials WHERE id=?', keyId)
    return billingStatus()
  }
  const key = input.trim()
  if (!openAIKeyPattern.test(key)) throw new AppError(400, 'Enter a complete OpenAI key starting with sk-.')
  let sealed: Buffer
  try { sealed = sealCredential(key, keyId) }
  catch { throw new AppError(503, 'The server could not encrypt this key. Check the local credential storage configuration.') }
  run(`INSERT INTO api_credentials (id,encrypted_value,last_four,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET encrypted_value=excluded.encrypted_value,last_four=excluded.last_four,updated_at=excluded.updated_at`,
    keyId, sealed, key.slice(-4), now())
  return billingStatus()
}

export const creditInput = z.object({ creditUsd: z.number().min(0).max(10_000_000).nullable(), since: z.iso.date().nullable() })
export function saveCredit(input: z.infer<typeof creditInput>) {
  if (input.creditUsd !== null && !input.since) throw new AppError(400, 'Choose the date the credit was loaded.')
  writeSettings({ creditUsd: input.creditUsd, since: input.creditUsd === null ? null : input.since })
  return billingStatus()
}

type CostPage = {
  data: { start_time: number; results: { amount?: { value?: number; currency?: string }; line_item?: string | null }[] }[]
  has_more?: boolean; next_page?: string | null
}

/** Real spend from OpenAI, in USD, per day and per line item, from `since` until now. */
export async function realSpend(request: typeof fetch = fetch) {
  const key = adminKey()
  if (!key) throw new AppError(400, 'Add an OpenAI Admin key first.')
  const settings = readSettings()
  const days = 31
  const from = settings.since ? Date.parse(settings.since + 'T00:00:00Z') : Date.now() - days * 86_400_000
  if (!Number.isFinite(from)) throw new AppError(400, 'The credit date is not valid.')
  const daily = new Map<string, number>()
  const items = new Map<string, number>()
  let total = 0
  let page: string | null | undefined
  let pages = 0
  do {
    const url = new URL('https://api.openai.com/v1/organization/costs')
    url.searchParams.set('start_time', String(Math.floor(from / 1000)))
    url.searchParams.set('bucket_width', '1d')
    url.searchParams.set('limit', '180')
    url.searchParams.append('group_by', 'line_item')
    if (page) url.searchParams.set('page', page)
    let response: Response
    try {
      response = await request(url, { headers: { Authorization: 'Bearer ' + key }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20_000) })
    } catch { throw new AppError(502, 'OpenAI could not be reached. Try again in a moment.') }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(403, 'OpenAI rejected this key for billing data. Use an organisation Admin key (it starts with sk-admin-), created by an organisation owner.')
    }
    if (!response.ok) throw new AppError(502, 'OpenAI returned an error (' + response.status + ') while reading costs.')
    const body = await response.json() as CostPage
    for (const bucket of body.data ?? []) {
      const day = new Date(bucket.start_time * 1000).toISOString().slice(0, 10)
      for (const result of bucket.results ?? []) {
        const value = Number(result.amount?.value ?? 0)
        if (!Number.isFinite(value) || (result.amount?.currency && result.amount.currency !== 'usd')) continue
        total += value
        daily.set(day, (daily.get(day) ?? 0) + value)
        const item = result.line_item || 'Other'
        items.set(item, (items.get(item) ?? 0) + value)
      }
    }
    page = body.has_more ? body.next_page : null
  } while (page && ++pages < 20)
  return {
    from: new Date(from).toISOString().slice(0, 10),
    spendUsd: total,
    remainingUsd: settings.creditUsd === null ? null : settings.creditUsd - total,
    creditUsd: settings.creditUsd,
    days: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, usd]) => ({ date, usd })),
    lineItems: [...items].map(([item, usd]) => ({ item, usd })).sort((a, b) => b.usd - a.usd),
    checkedAt: now(),
  }
}
