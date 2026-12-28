import { spawn } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

const servers = []
const password = 'correct horse battery staple'
async function boot(port) {
  const data = await mkdtemp(join(tmpdir(), 'b2-transfer-check-'))
  const process = spawn(globalThis.process.execPath, ['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],
    { env: { ...globalThis.process.env, OPENAI_API_KEY: '', B2_DATA_DIR: data }, stdio: 'ignore' })
  servers.push(process)
  const url = 'http://127.0.0.1:' + port + '/api/'
  for (let i=0; i<80; i++) {
    try { if ((await fetch(url + 'status')).ok) return url } catch {}
    await wait(250)
  }
  throw Error('Test server did not start')
}
async function request(url, path, data, raw = false) {
  const response = await fetch(url + path, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' },
    body: raw ? data : JSON.stringify(data),
  })
  if (!response.ok) throw Error(path + ' ' + response.status + ' ' + await response.text())
  return response
}
try {
  const src = await boot(3161), dst = await boot(3162)
  const exam = await (await request(src, 'runs', { scope: { mode: 'exam' }, source: 'demo' })).json()
  const attempt = await (await request(src, 'runs/' + exam.id + '/start', { paper: 'listening', timed: false })).json()
  await request(src, 'attempts/' + attempt.id + '/play', { part: 1, question: 1 })
  const writing = await (await request(src, 'runs/' + exam.id + '/start', { paper: 'writing', timed: true })).json()
  await request(src, 'attempts/' + writing.id + '/submit', { answers: {}, marked: [] })
  const extra = await (await request(src, 'runs', { scope: { mode: 'exercise', paper: 'listening', part: 1 }, source: 'demo' })).json()
  const extraAttempt = await (await request(src, 'runs/' + extra.id + '/start', { paper: 'listening', timed: false })).json()
  await request(src, 'attempts/' + extraAttempt.id + '/submit', { answers: {}, marked: [] })
  let extraReport
  for (let i=0; i<40; i++) {
    extraReport = await (await request(src, 'attempts/' + extraAttempt.id)).json()
    if (extraReport.state === 'graded') break
    await wait(100)
  }
  assert.equal(extraReport.state, 'graded')
  const repeated = await (await request(src, 'attempts/' + writing.id + '/reset', { part: 2 })).json()
  await request(src, 'api-key', { key: 'sk-test123456789012345678901234' })
  const exportRequest = { target: 'all', password, settings: true, key: true, phases: {},
    browser: { theme: 'dark', speed: 0.9 } }
  const encrypted = Buffer.from(await (await request(src, 'transfer/export', exportRequest)).arrayBuffer())
  assert.ok(encrypted.length > 10000)
  assert.equal(encrypted.includes(Buffer.from('sk-test123456789')), false)
  const payload = (secret, options = {}) => Buffer.concat([Buffer.from(JSON.stringify({ password: secret, settings: true, key: true, ...options }) + '\n'), encrypted])
  const bad = await fetch(dst + 'transfer/import', { method:'POST', headers:{ 'Content-Type':'application/octet-stream' }, body: payload('wrong password 123') })
  assert.equal(bad.status, 400)
  assert.equal((await (await request(dst, 'runs')).json()).length, 0)
  const result = await (await request(dst, 'transfer/import', payload(password), true)).json()
  assert.equal(result.added, 3)
  assert.equal(result.keyImported, true)
  assert.equal(result.browser.theme, 'dark')
  const restored = await (await request(dst, 'attempts/' + attempt.id)).json()
  assert.equal(restored.plays['1:extract-1'], 1)
  const importedReset = await (await request(dst, 'attempts/' + repeated.id)).json()
  assert.equal(importedReset.previousId, writing.id)
  assert.equal(importedReset.endsAt, repeated.endsAt)
  assert.deepEqual(importedReset.units.map(unit => unit.part), [2])
  const audio = restored.units[0].clips[0].media.url
  assert.ok((await fetch(new URL(audio, dst))).ok)
  assert.ok((await (await request(dst, 'status')).json()).savedKey)
  const importedReport = await (await request(dst, 'attempts/' + extraAttempt.id)).json()
  assert.equal(importedReport.state, 'graded')
  assert.match(importedReport.report.parts[0].outcomes[0].clip.url, /#t=/)
  const again = await (await request(dst, 'transfer/import', payload(password), true)).json()
  assert.equal(again.skipped, 3)
  const pdfBlank = await (await request(dst, 'print/' + exam.id + '?mode=blank')).text()
  const pdfSolutions = await (await request(dst, 'print/' + exam.id + '?mode=solutions')).text()
  assert.match(pdfBlank, /Mapping a neighbourhood/)
  assert.doesNotMatch(pdfBlank, /Answer key/)
  assert.match(pdfSolutions, /Answer key/)
  const notGraded = await fetch(dst + 'print/' + exam.id + '?mode=corrected')
  assert.equal(notGraded.status, 409)
  const practice = await (await request(dst, 'runs', { scope: { mode: 'exercise', paper: 'reading', part: 1 }, source: 'demo' })).json()
  const reading = await (await request(dst, 'runs/' + practice.id + '/start', { paper: 'reading', timed: false })).json()
  await request(dst, 'attempts/' + reading.id + '/submit', { answers: {}, marked: [] })
  let graded
  for (let i=0; i<40; i++) {
    graded = await (await request(dst, 'attempts/' + reading.id)).json()
    if (graded.state === 'graded') break
    await wait(100)
  }
  assert.equal(graded.state, 'graded')
  const corrected = await (await request(dst, 'print/' + practice.id + '?mode=corrected')).text()
  assert.match(corrected, /Results and feedback/)
  assert.match(corrected, /Your answer/)
  assert.match(corrected, /Question 1 · 0\/1/)
  console.log('Transfer, key encryption, duplicate handling, media and printable versions verified.')
} finally {
  for (const server of servers) server.kill()
}
