/**
 * What people see when something goes wrong.
 *
 * Students, teachers and academy administrators get plain, commercial wording.
 * The platform administrator is the only person who sees the technical detail
 * (provider names, key formats, status codes), because they are the one who can fix it.
 */

/** Words that must never reach a student, teacher or academy administrator. */
const technical = /\b(api|openai|open ai|key|keys|token|tokens|model|models|provider|credential|webrtc|realtime|sk-|kokoro|endpoint|http|status|organisation|organization|project|balance)\b/i

/** Messages that are already safe to show, keyed by what went wrong. */
const commercial = {
  unavailable: 'AI features are not available right now. Your practice is saved, and you can still use the demo material.',
  budget: 'This would go over the monthly limit for your academy. Try a shorter exercise, or ask your administrator to raise the limit.',
  accountBudget: 'This would go over your personal monthly AI limit. Try a shorter exercise or ask your academy administrator to raise the limit.',
  busy: 'We are handling a lot of requests right now. Please try again in a minute.',
  temporary: 'The service is busy. Please try again shortly.',
  tryLater: 'Something went wrong on our side. Your progress is saved. Please try again shortly.',
  blocked: 'AI is not available for your account. Your teacher will mark this work instead.',
  voice: 'Live speaking practice is not available right now. You can still practise with the scripted conversation.',
  voices: 'Spoken audio is not available on this computer right now. Ask your administrator to check the audio settings.',
  model: 'This exercise cannot be generated right now. Please try again later or choose a different exercise.',
} as const

export type Audience = 'platform' | 'academy' | 'student' | 'teacher' | 'local'

/**
 * Keeps the detailed message for the platform administrator and the local owner,
 * and replaces anything technical with a commercial one for everybody else.
 */
export function customerMessage(message: string, status: number, code: string, audience: Audience): string {
  if (audience === 'platform' || audience === 'local') return message
  if (code === 'credential' || code === 'provider' || code === 'quota') return commercial.unavailable
  if (code === 'budget' || code === 'reserved') return commercial.budget
  if (code === 'account-budget') return commercial.accountBudget
  if (code === 'rate' || status === 429) return commercial.busy
  if (code === 'blocked') return commercial.blocked
  if (code === 'voice') return commercial.voice
  if (code === 'voices') return commercial.voices
  if (code === 'model') return commercial.model
  if (status >= 500) return commercial.tryLater
  if (technical.test(message)) return commercial.unavailable
  return message
}

