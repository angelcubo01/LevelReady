import { cookies } from 'next/headers'
import { cache } from 'react'
import B2Ready from './levelready'
import { SignIn } from './workspace-account'
import { formerDemoDatabase, liveWorkspace, personalWorkspace, sessionCookie, workspaceAuth } from '../lib/multiacademy/workspace'
import { academyAccounts } from '../lib/multiacademy/accounts'
import { one } from '../lib/db'
import Administration from './administration'
import TeacherWorkspace from './teacher-workspace'
import { levelOf } from '../lib/levels'
import { studentLanguage } from '../lib/multiacademy/student-language'
import { StudentLanguage } from './student-language'

export const dynamic = 'force-dynamic'
const signedInUser = cache(async () => workspaceAuth().session((await cookies()).get(sessionCookie)?.value ?? ''))

export async function generateMetadata() {
  if (!liveWorkspace() && !personalWorkspace()) return {}
  const user = await signedInUser()
  if (user?.role !== 'STUDENT' || user.mustChangePassword) return {}
  const { examLong } = levelOf(user.level)
  const description = studentLanguage(user.id) === 'es'
    ? `Simulacros de ${examLong}, práctica por partes y correcciones.` : `${examLong} mock exams, practice by part and feedback.`
  return { title: `LevelReady · ${examLong}`, description }
}

function StudentHome({ user, academy }: { user: NonNullable<Awaited<ReturnType<typeof signedInUser>>>; academy?: string }) {
  const locale = studentLanguage(user.id)
  return <StudentLanguage locale={locale}><B2Ready studentLocale={locale} accountLevel={user.level} personalEmail={user.email}
    workspaceName={academy} displayName={user.firstName + ' ' + user.lastName} /></StudentLanguage>
}

export default async function Home() {
  if (formerDemoDatabase()) return <main className="workspace-login"><p>This database is no longer served. Open the main LevelReady installation.</p></main>
  if (liveWorkspace()) {
    const user = await signedInUser()
    if (!user || user.mustChangePassword) return <main className="workspace-login"><SignIn
      mode={user ? 'temporary' : 'login'} email={user?.email} workspaceName="LevelReady" /></main>
    if (user.role === 'SUPER_ADMIN' || user.role === 'ACADEMY_ADMIN') return <StudentLanguage locale={studentLanguage(user.id)}><Administration user={user} initial={academyAccounts(user)} /></StudentLanguage>
    const academy = one<{name: string}>('SELECT name FROM academies WHERE id=?', user.academyId)
    if (user.role === 'TEACHER') return <StudentLanguage locale={studentLanguage(user.id)}><TeacherWorkspace user={user} academy={academy?.name ?? 'Academy'} /></StudentLanguage>
    return <StudentHome user={user} academy={academy?.name} />
  }
  const workspace = personalWorkspace()
  if (!workspace) return <B2Ready />
  const user = await signedInUser()
  if (!user || user.id !== workspace.owner_id || user.academyId !== workspace.academy_id || user.role !== 'STUDENT') {
    return <main className="workspace-login"><SignIn mode="login" /></main>
  }
  if (user.mustChangePassword) return <main className="workspace-login"><SignIn mode="temporary" email={user.email} /></main>
  return <StudentHome user={user} />
}
