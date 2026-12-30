import { AsyncLocalStorage } from 'node:async_hooks'
import type { Level } from '../levels'

/** `actorId` is set when a teacher works inside a student's library: ownership follows
 * `userId`, while AI permission and billing checks follow the person who is acting. */
export type PracticeContext = { userId: string; academyId: string; actorId?: string; readOnly?: boolean; studentLevel?: Level }
const registry = globalThis as typeof globalThis & { b2PracticeContext?: AsyncLocalStorage<PracticeContext | undefined> }
const context = registry.b2PracticeContext ??= new AsyncLocalStorage<PracticeContext | undefined>()

export const practiceContext = () => context.getStore()
/** A teacher looking at a student: nothing may be generated, submitted or expired on their behalf. */
export const viewing = () => Boolean(context.getStore()?.readOnly)
export const acting = () => context.getStore()?.actorId ?? context.getStore()?.userId
export function withPractice<T>(scope: PracticeContext | undefined, callback: () => T) {
  return context.run(scope, callback)
}
