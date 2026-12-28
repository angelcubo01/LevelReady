import { cookies } from 'next/headers'
import B2Ready from './levelready'
import WorkspaceAccount from './workspace-account'
import { formerDemoDatabase, liveWorkspace, personalWorkspace, sessionCookie, workspaceAuth } from '../lib/multiacademy/workspace'
import { academyAccounts } from '../lib/multiacademy/accounts'
import { one } from '../lib/db'
import Administration from './administration'
import TeacherWorkspace from './teacher-workspace'

export const dynamic = 'force-dynamic'

export default async function Home() {
  if (formerDemoDatabase()) return <main className="workspace-login"><p>This database is no longer served. Open the main LevelReady installation.</p></main>
  if (liveWorkspace()) {
    const user = workspaceAuth().session((await cookies()).get(sessionCookie)?.value ?? '')
    if (!user || user.mustChangePassword) return <main className="workspace-login"><WorkspaceAccount
      mode={user ? 'temporary' : 'login'} email={user?.email} workspaceName="LevelReady" /></main>
    if (user.role === 'SUPER_ADMIN' || user.role === 'ACADEMY_ADMIN') return <Administration user={user} initial={academyAccounts(user)} />
    const academy = one<{name: string}>('SELECT name FROM academies WHERE id=?', user.academyId)
    if (user.role === 'TEACHER') return <TeacherWorkspace user={user} academy={academy?.name ?? 'Academy'} />
    return <B2Ready personalEmail={user.email} workspaceName={academy?.name} displayName={user.firstName + ' ' + user.lastName} />
  }
  const workspace = personalWorkspace()
  if (!workspace) return <B2Ready />
  const user = workspaceAuth().session((await cookies()).get(sessionCookie)?.value ?? '')
  if (!user || user.id !== workspace.owner_id || user.academyId !== workspace.academy_id || user.role !== 'STUDENT') {
    return <main className="workspace-login"><WorkspaceAccount mode="login" /></main>
  }
  if (user.mustChangePassword) return <main className="workspace-login"><WorkspaceAccount mode="temporary" email={user.email} /></main>
  return <B2Ready personalEmail={user.email} displayName={user.firstName + ' ' + user.lastName} />
}
