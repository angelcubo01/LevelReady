import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('OpenAI billing keeps the Admin key sealed and subtracts real spend from the loaded credit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'b2-billing-'))
  process.env.B2_DATA_DIR = directory
  process.env.B2_CREDENTIAL_MASTER_KEY = 'cd'.repeat(32)
  const { database } = await import('../lib/db')
  const { migrateMultiacademy } = await import('../lib/multiacademy/migrations')
  const billing = await import('../lib/multiacademy/openai-billing')
  const db = database()
  try {
    migrateMultiacademy(db)
    const secret = 'sk-admin-fixture' + 'x'.repeat(30) + 'TAIL'
    const status = billing.saveAdminKey(secret)
    assert.deepEqual(status.key?.lastFour, 'TAIL')
    assert.ok(!JSON.stringify(status).includes(secret), 'the key is never returned')
    const stored = db.prepare("SELECT encrypted_value FROM api_credentials WHERE id='openai-admin-key'").get()?.encrypted_value as Uint8Array
    assert.ok(!Buffer.from(stored).toString('utf8').includes(secret), 'the key is stored encrypted')
    assert.throws(() => billing.saveCredit({ creditUsd: 50, since: null }), /date/)
    billing.saveCredit({ creditUsd: 50, since: '2026-12-01' })

    const urls: URL[] = []
    const fake: typeof fetch = async (target, options) => {
      const url = new URL(String(target))
      urls.push(url)
      assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer ' + secret)
      if (!url.searchParams.has('page')) return Response.json({
        data: [{ start_time: Date.UTC(2026, 11, 1) / 1000, results: [{ amount: { value: 4.5, currency: 'usd' }, line_item: 'gpt-6-luna, input' }] }],
        has_more: true, next_page: 'p2',
      })
      return Response.json({ data: [{ start_time: Date.UTC(2026, 11, 2) / 1000, results: [
        { amount: { value: 1.25, currency: 'usd' }, line_item: 'gpt-6-luna, input' },
        { amount: { value: 0.25, currency: 'usd' }, line_item: null },
      ] }], has_more: false })
    }
    const live = await billing.realSpend(fake)
    assert.equal(urls[0].pathname, '/v1/organization/costs')
    assert.equal(urls[0].searchParams.get('start_time'), String(Date.UTC(2026, 11, 1) / 1000))
    assert.equal(live.spendUsd, 6)
    assert.equal(live.remainingUsd, 44)
    assert.deepEqual(live.days, [{ date: '2026-12-01', usd: 4.5 }, { date: '2026-12-02', usd: 1.5 }])
    assert.deepEqual(live.lineItems[0], { item: 'gpt-6-luna, input', usd: 5.75 })

    await assert.rejects(billing.realSpend(async () => new Response('', { status: 403 })), /Admin key/)
    billing.saveAdminKey(null)
    await assert.rejects(billing.realSpend(fake), /Add an OpenAI Admin key/)
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }) }
})
