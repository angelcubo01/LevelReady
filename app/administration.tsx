'use client'

import { useState, type FormEvent } from 'react'
import { Building2, ChartColumn, LayoutGrid, Settings, Sparkles, Users, UsersRound, Wallet } from 'lucide-react'
import type { academyAccounts } from '../lib/multiacademy/accounts'
import type { Identity } from '../lib/multiacademy/auth'
import PlatformAcademies from './platform-academies'
import WorkspaceAccount from './workspace-account'
import ThemeSwitch from './theme-switch'
import AccountMenu from './account-menu'
import UsageInsights from './usage-insights'
import AdminModels from './admin-models'
import AdminBilling from './admin-billing'
import AdminGroups from './admin-groups'
import AccountControls from './account-controls'
import { Req, RequiredNote } from './admin-ui'
import { levelLabel } from './level-label'
import { api, message } from './client'

type Directory = ReturnType<typeof academyAccounts>
type Account = Directory['accounts'][number]
const roles = { SUPER_ADMIN: 'Platform administrator', ACADEMY_ADMIN: 'Academy administrator', TEACHER: 'Teacher', STUDENT: 'Student' }

export default function Administration({ user, initial }: { user: Identity; initial: Directory }) {
  const platform = user.role === 'SUPER_ADMIN'
  const [view, setView] = useState(platform ? 'billing' : 'users')
  const [data, setData] = useState(initial)
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState<Account>()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const options = [
    ...(platform ? [{ id: 'billing', title: 'Academies & Billing', icon: Building2 }] : []),
    { id: 'usage', title: 'Usage', icon: ChartColumn },
    ...(platform ? [{ id: 'models', title: 'AI models', icon: Sparkles }, { id: 'openai', title: 'OpenAI credit', icon: Wallet }] : []),
    { id: 'users', title: 'Users', icon: Users },
    { id: 'groups', title: 'Groups', icon: UsersRound },
    { id: 'account', title: 'My Account', icon: Settings },
  ]
  const name = platform ? 'Platform' : data.academies[0]?.name ?? 'Academy'
  const canEdit = (account: Account) => account.role !== 'SUPER_ADMIN' &&
    (platform || account.role === 'TEACHER' || account.role === 'STUDENT')

  async function save(values: object, text: string, close = false) {
    setBusy(true)
    setNotice('')
    setProblem('')
    try {
      setData(await api<Directory>('accounts', 'POST', values))
      setNotice(text)
      if (close) { setEditing(undefined); setCreating(false) }
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const profile = { firstName: form.get('firstName'), lastName: form.get('lastName'), email: form.get('email') }
    if (editing) void save({ action: 'edit', userId: editing.id, ...profile }, 'Account updated.', true)
    else void save({
      action: 'create', ...profile, role: form.get('role'), password: form.get('password'),
      ...(form.get('level') ? { level: form.get('level') } : {}),
      ...(platform ? { academyId: form.get('academyId') } : {}),
    }, 'Account created. Give the user the temporary password separately.', true)
  }

  return <div className="shell">
    <aside className={'sidebar' + (menu ? ' sidebar-open' : '')}>
      <a className="brand" href="/"><img src="/levelready.svg" width={46} height={46} alt="" /><span>LevelReady</span></a>
      <nav aria-label="Administration">{options.map(({ id, title, icon: Icon }) =>
        <button key={id} type="button" className={'nav-link' + (view === id ? ' selected' : '')} aria-current={view === id ? 'page' : undefined}
          onClick={() => { setView(id); setMenu(false); setProblem(''); setNotice('') }}>
          <Icon size={18} />{title}
        </button>)}</nav>
      <div className="sidebar-bottom"><p>{user.firstName} {user.lastName}</p><small>{roles[user.role]}</small></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle icon-button" aria-label="Toggle navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}><LayoutGrid size={21} /></button>
        <div className="breadcrumbs"><span>{name}</span><strong>{options.find(item => item.id === view)?.title}</strong></div>
        <ThemeSwitch />
        <AccountMenu email={user.email} name={user.firstName + ' ' + user.lastName} role={roles[user.role]} />
      </header>
      <main className="main demo-main">
        {problem && <p className="notice notice-error" role="alert">{problem}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {platform && view === 'billing' && <PlatformAcademies onUpdate={() => {
          void api<Directory>('accounts').then(setData).catch(error => setProblem(message(error)))
        }} />}
        {view === 'usage' && <UsageInsights />}
        {platform && view === 'models' && <AdminModels />}
        {platform && view === 'openai' && <AdminBilling />}
        {view === 'account' && <WorkspaceAccount mode="account" email={user.email} workspaceName={name} />}
        {view === 'groups' && <AdminGroups accounts={data.accounts} academies={data.academies} platform={platform} />}
        {view === 'users' && <>
          <section className="surface demo-panel">
            <h1>Users</h1>
            <div className="demo-actions"><button type="button" className="btn btn-primary" disabled={busy}
              onClick={() => { setCreating(!creating); setEditing(undefined) }}>{creating ? 'Cancel' : 'Add user'}</button></div>
            <div className="demo-table-scroll"><table className="demo-table">
              <thead><tr>{['Name', 'Email', 'Role', 'Academy', 'Status', 'Action'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
              <tbody>{data.accounts.map(account => <tr key={account.id}>
                <td>{account.first_name} {account.last_name}</td><td>{account.email}</td><td>{roles[account.role]}</td>
                <td>{account.academy_name ?? 'Platform'}</td>
                <td>{account.active ? account.must_change_password ? 'Password change required' : 'Active' : 'Inactive'}{account.ai_blocked ? ' · AI blocked' : ''}{account.parts_only ? ' · Parts only' : ''}{account.role === 'STUDENT' || account.role === 'TEACHER' ? ' · ' + levelLabel(account.level) : ''}</td>
                <td>{canEdit(account) && <button type="button" className="btn btn-outline" disabled={busy}
                  onClick={() => { setEditing(account); setCreating(false) }}>Manage</button>}</td>
              </tr>)}</tbody>
            </table></div>
          </section>
          {(creating || editing) && <section className="surface demo-panel" key={editing?.id ?? 'new-account'}>
            <h2>{editing ? 'Edit account' : 'Add user'}</h2>
            <form className="demo-form" onSubmit={submitAccount}>
              <RequiredNote />
              <div className="demo-two-columns">
                <label><span className="field-label">First name<Req /></span><input name="firstName" required maxLength={80} defaultValue={editing?.first_name} /></label>
                <label><span className="field-label">Last name<Req /></span><input name="lastName" required maxLength={80} defaultValue={editing?.last_name} /></label>
                <label><span className="field-label">Email<Req /></span><input name="email" required type="email" maxLength={254} defaultValue={editing?.email} /></label>
                {!editing && <>
                  {platform && <label><span className="field-label">Academy<Req /></span><select name="academyId" required defaultValue="">
                    <option value="" disabled>Choose an academy</option>
                    {data.academies.filter(item => item.active && item.id !== 'personal-workspace').map(item =>
                      <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select></label>}
                  <label><span className="field-label">Role<Req /></span><select name="role" defaultValue="STUDENT">
                    <option value="STUDENT">Student</option><option value="TEACHER">Teacher</option>
                    {platform && <option value="ACADEMY_ADMIN">Academy administrator</option>}
                  </select></label>
                  <label><span className="field-label">Exam level</span><select name="level" defaultValue="b2">
                    <option value="b1">B1 Preliminary</option><option value="b2">B2 First</option><option value="c1">C1 Advanced</option>
                  </select></label>
                  <label><span className="field-label">Temporary password<Req /></span><input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={256} /></label>
                </>}
              </div>
              <div className="demo-actions">
                <button type="submit" className="btn btn-primary" disabled={busy}>{editing ? 'Save account' : 'Create account'}</button>
                {editing && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
                  if (editing.active && !window.confirm('Deactivate this account and end its sessions?')) return
                  void save({ action: 'status', userId: editing.id, active: !editing.active }, 'Account status updated.', true)
                }}>{editing.active ? 'Deactivate' : 'Reactivate'}</button>}
              </div>
            </form>
            {editing && <form className="demo-form" onSubmit={event => {
              event.preventDefault()
              if (!window.confirm('Reset this password and end the user’s sessions?')) return
              const form = new FormData(event.currentTarget)
              void save({ action: 'reset', userId: editing.id, password: form.get('password') }, 'Password reset. Give the user the temporary password separately.', true)
            }}>
              <label><span className="field-label">New temporary password<Req /></span><input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={256} /></label>
              <button type="submit" className="btn btn-outline" disabled={busy}>Reset password</button>
            </form>}
            {editing && canEdit(editing) && <AccountControls account={editing} busy={busy} onChange={(values, text, close) => void save(values, text, close)} />}
          </section>}
        </>}
      </main>
    </div>
  </div>
}
