import { test } from 'node:test'
import assert from 'node:assert/strict'
import { customerMessage } from '../lib/customer-messages'

const technical = /\b(api|openai|key|token|model|provider|credential|webrtc|realtime|sk-|kokoro)\b/i

// Everything a provider or the server can throw, as written in the code.
const failures: [string, number, string][] = [
  ['Check your API key and model access in your OpenAI project.', 400, 'credential'],
  ['Check your OpenAI balance.', 429, 'quota'],
  ['OpenAI temporarily limited requests. Try again shortly.', 429, 'rate'],
  ['The selected model is unavailable for this OpenAI project.', 400, 'credential'],
  ['The selected model declined this request. Check your model settings.', 400, 'request'],
  ['The AI service could not complete the request. Your progress is saved.', 502, 'provider'],
  ['AI generation is currently unavailable. Contact your platform administrator.', 400, 'credential'],
  ['This exceeds the remaining budget. Try a single part or contact your platform administrator.', 402, 'budget'],
  ['Another request is using the available budget. Try again when it finishes.', 409, 'reserved'],
  ['AI is unavailable for this account or academy.', 403, 'credential'],
  ['Live voice requires the OpenAI API.', 400, 'credential'],
  ['OpenAI did not return a session ID.', 502, 'provider'],
  ['The provider did not return a photo.', 502, 'provider'],
  ['The speech model returned an empty recording.', 502, 'provider'],
  ['Add your OpenAI API key first.', 400, 'request'],
  ['The server could not encrypt this key.', 503, 'request'],
]

test('students, teachers and academy administrators never see technical wording', () => {
  for (const audience of ['student', 'teacher', 'academy'] as const) {
    for (const [message, status, code] of failures) {
      const shown = customerMessage(message, status, code, audience)
      assert.doesNotMatch(shown, technical, `${audience} saw: ${shown}`)
      assert.ok(shown.length > 20, 'message is a full sentence')
    }
  }
})

test('the platform administrator and a local owner keep the detail they need to fix things', () => {
  for (const audience of ['platform', 'local'] as const) {
    for (const [message, status, code] of failures) assert.equal(customerMessage(message, status, code, audience), message)
  }
})

test('ordinary messages are left alone', () => {
  assert.equal(customerMessage('Choose a saved sample report.', 409, 'request', 'student'), 'Choose a saved sample report.')
  assert.equal(customerMessage('Exam not found.', 404, 'request', 'teacher'), 'Exam not found.')
  assert.equal(customerMessage('This email is already in use.', 409, 'request', 'academy'), 'This email is already in use.')
})

test('unknown server failures stay vague and calm', () => {
  const shown = customerMessage('SQLITE_CONSTRAINT: FOREIGN KEY failed', 500, 'request', 'student')
  assert.doesNotMatch(shown, /sqlite|constraint|foreign/i)
})
