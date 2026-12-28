import { AppError, database, one } from '../db'
import { AuthenticationService } from './auth'

export const personalAcademyId = 'personal-workspace'
export const personalOwnerId = 'personal-workspace-owner'
export const sessionCookie = 'b2ready-workspace-session'

export type PersonalWorkspace = { academy_id: string; owner_id: string; migrated_at: string }

export function personalWorkspace(): PersonalWorkspace | undefined {
  if (!one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='personal_workspace'")) return undefined
  return one<PersonalWorkspace>('SELECT academy_id, owner_id, migrated_at FROM personal_workspace WHERE singleton=1')
}

export function workspaceAuth() { return new AuthenticationService(database()) }

export function liveWorkspace() {
  return Boolean(one("SELECT 1 FROM sqlite_schema WHERE name='live_workspace'") && one('SELECT 1 FROM live_workspace WHERE singleton=1'))
}

export function formerDemoDatabase() {
  return Boolean(one("SELECT 1 FROM sqlite_schema WHERE name='demo_installation' AND type='table'"))
}

export function requireSignedIn(token: string, allowTemporary = false) {
  const identity = workspaceAuth().session(token)
  if (!identity) throw new AppError(401, 'Sign in to LevelReady.')
  if (identity.mustChangePassword && !allowTemporary) throw new AppError(403, 'Change your temporary password to continue.')
  return identity
}

export function requireWorkspaceOwner(workspace: PersonalWorkspace, token: string, allowTemporary = false) {
  const identity = requireSignedIn(token, allowTemporary)
  if (identity.id !== workspace.owner_id || identity.academyId !== workspace.academy_id || identity.role !== 'STUDENT') {
    throw new AppError(403, 'You do not have access to Personal Workspace.')
  }
  return identity
}

/** The old engine uses one library. Fail closed if its tables contain data outside
 * the personal workspace until the engine is replaced with tenant-aware queries. */
export function requirePersonalLibrary(workspace: PersonalWorkspace) {
  const foreign = one(`
    SELECT 1 FROM runs r LEFT JOIN run_ownership o ON o.run_id=r.id
      WHERE o.run_id IS NULL OR o.academy_id<>? OR o.user_id<>?
    UNION ALL
    SELECT 1 FROM media m LEFT JOIN personal_media o ON o.media_id=m.id
      WHERE o.media_id IS NULL OR o.academy_id<>? OR o.user_id<>?
    UNION ALL
    SELECT 1 FROM usage u LEFT JOIN personal_usage o ON o.usage_id=u.id
      WHERE o.usage_id IS NULL OR o.academy_id<>? OR o.user_id<>?
    LIMIT 1
  `, workspace.academy_id, workspace.owner_id, workspace.academy_id, workspace.owner_id, workspace.academy_id, workspace.owner_id)
  if (foreign) throw new AppError(503, 'Personal Workspace could not verify the library. Contact the platform administrator.')
}
