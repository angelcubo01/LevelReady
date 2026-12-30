import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hashPassword, AuthenticationService } from '../lib/multiacademy/auth'
import { initializePlatform } from '../lib/multiacademy/platform-installation'

test('account credentials are generated, emailed privately, rotated, and failures are reported', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'levelready-access-'))
  process.env.B2_DATA_DIR = dir
  process.env.RESEND_API_KEY = 'test-key'
  const originalFetch = globalThis.fetch
  const messages: Array<{ to: string[]; text: string; html: string }> = []
  let fail = false
  globalThis.fetch = (async (_url, init) => {
    messages.push(JSON.parse(String(init?.body)))
    return new Response(null, { status: fail ? 500 : 200 })
  }) as typeof fetch
  const { database } = await import('../lib/db')
  const { changeAccount } = await import('../lib/multiacademy/accounts')
  const { platformChange } = await import('../lib/multiacademy/platform-admin')
  const db = database()
  try {
    initializePlatform(db, 'root@example.test', await hashPassword('initial root password'))
    const auth = new AuthenticationService(db)
    const root = (await auth.signIn('root@example.test', 'initial root password')).user
    const academy = await platformChange(root, { action: 'create', code: 'TEST', name: 'Test', contactEmail: 'info@example.test', country: 'ES', phone: '', address: '', notes: '', monthlyBudgetCents: 500, administrator: { firstName: 'Admin', lastName: 'Test', email: 'admin@example.test' } })
    assert.equal('emailSent' in academy && academy.emailSent, true)
    assert.deepEqual(messages[0].to, ['admin@example.test'])
    const adminPassword = messages[0].text.match(/temporal: ([^\n]+)/)![1]
    assert.equal((await auth.signIn('admin@example.test', adminPassword)).user.mustChangePassword, true)
    const input = { action: 'create', academyId: academy.academyId, role: 'STUDENT', firstName: '<Student>', lastName: 'Test', email: 'student@example.test' }
    await assert.rejects(changeAccount(root, { ...input, password: 'chosen by admin' }))
    const created = await changeAccount(root, input)
    assert.equal(created.emailSent, true)
    assert.deepEqual(messages[1].to, ['student@example.test'])
    assert.ok(messages[1].html.includes('&lt;Student&gt;'))
    const first = messages[1].text.match(/temporal: ([^\n]+)/)![1]
    assert.notEqual(first, adminPassword)
    const student = await auth.signIn('student@example.test', first)
    assert.equal(student.user.mustChangePassword, true)
    await assert.rejects(changeAccount(root, { action: 'reset', userId: student.user.id, password: 'chosen by admin' }))
    const reset = await changeAccount(root, { action: 'reset', userId: student.user.id })
    assert.equal(reset.emailSent, true)
    assert.equal(auth.session(student.token), null)
    const second = messages[2].text.match(/temporal: ([^\n]+)/)![1]
    assert.notEqual(first, second)
    await assert.rejects(auth.signIn('student@example.test', first))
    assert.equal((await auth.signIn('student@example.test', second)).user.mustChangePassword, true)
    fail = true
    assert.equal((await changeAccount(root, { action: 'reset', userId: student.user.id })).emailSent, false)
  } finally {
    globalThis.fetch = originalFetch
    delete process.env.RESEND_API_KEY
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
