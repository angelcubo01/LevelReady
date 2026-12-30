'use client'

import { useStudentText } from './student-language'
import { Dashboard, Drawer, useWorkspaceView } from './workspace-ui'
import { eur } from '../lib/exam'
import type { adminInsights } from '../lib/multiacademy/insights'
import type { academyGroups } from '../lib/multiacademy/teaching'
import { useEffect, useState, type FormEvent } from 'react'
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
  const { t, locale } = useStudentText()
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [academyId, setAcademyId] = useState('')
  const [academyPanel, setAcademyPanel] = useState<{ id: string; tab: 'Budget' | 'AI' }>()
  const [usage, setUsage] = useState<ReturnType<typeof adminInsights>>()
  const [groups, setGroups] = useState<number>()
  const [data, setData] = useState(initial)
  const [editing, setEditing] = useState<Account>()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const options = [
    { id: 'home', title: 'Home', icon: LayoutGrid },
    ...(platform ? [{ id: 'billing', title: 'Academies', icon: Building2 }] : []),
    { id: 'users', title: 'Users', icon: Users },
    { id: 'groups', title: 'Groups', icon: UsersRound },
    { id: 'usage', title: 'Usage', icon: ChartColumn },
    ...(platform ? [{ id: 'models', title: 'AI models', icon: Sparkles }, { id: 'openai', title: 'OpenAI credit', icon: Wallet }] : []),
    { id: 'account', title: 'My Account', icon: Settings },
  ]
  const { view, navigate, menu, setMenu } = useWorkspaceView(options, 'home')
  useEffect(() => {
    setEditing(undefined)
    setCreating(false)
    if (view !== 'billing') setAcademyPanel(undefined)
    if (view !== 'home') return
    setQuery('')
    setRole('')
    setStatus('')
    setLevel('')
    setAcademyId('')
    let active = true
    Promise.all([api<ReturnType<typeof adminInsights>>('insights'), api<ReturnType<typeof academyGroups>>('groups')])
      .then(([insights, result]) => {
        if (active) { setUsage(insights); setGroups(result.groups.filter(group => group.active).length) }
      }).catch(e => { if (active) setProblem(message(e)) })
    return () => { active = false }
  }, [view])
  const visible = data.accounts.filter(account =>
    (!role || role === account.role) && (!level || (level === account.level && ['STUDENT', 'TEACHER'].includes(account.role))) &&
    (!status || Boolean(account.active) === (status === 'active')) && (!academyId || account.academy_id === academyId) &&
    [account.first_name, account.last_name, account.email, account.academy_name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const name = platform ? t("Platform") : data.academies[0]?.name ?? t("Academy")
  const canEdit = (account: Account) => account.role !== 'SUPER_ADMIN' &&
    (platform || account.role === 'TEACHER' || account.role === 'STUDENT')

  async function save(values: object, text: string, close = false) {
    setBusy(true)
    setNotice('')
    setProblem('')
    try {
      const result = await api<Directory & { emailSent?: boolean }>('accounts', 'POST', values)
      setData(result)
      setNotice(result.emailSent === false ? t('The account was updated, but the access email could not be sent. The old password no longer works. Reset the password to try again.') : t(text))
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
      action: 'create', ...profile, role: form.get('role'),
      ...(form.get('level') ? { level: form.get('level') } : {}),
      ...(platform ? { academyId: form.get('academyId') } : {}),
    }, 'Account created. An access email was sent.', true)
  }

  return <div className="shell">
    {menu && <button className="menu-shade" aria-label={t('Close')} onClick={() => setMenu(false)}/>}
    <aside className={'sidebar' + (menu ? ' sidebar-open' : '')}>
      <a className="brand" href="/"><img src="/levelready.svg" width={46} height={46} alt="" /><span>LevelReady</span></a>
      <nav aria-label={t("Administration")}>{options.map(({ id, title, icon: Icon }) =>
        <button key={id} type="button" className={'nav-link' + (view === id ? ' selected' : '')} aria-current={view === id ? 'page' : undefined}
          onClick={() => { navigate(id); setProblem(''); setNotice('') }}>
          <Icon size={18} />{t(title)}
        </button>)}</nav>
      <div className="sidebar-bottom"><p>{user.firstName} {user.lastName}</p><small>{t(roles[user.role])}</small></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle icon-button" aria-label={t("Toggle navigation")} aria-expanded={menu} onClick={() => setMenu(!menu)}><LayoutGrid size={21} /></button>
        <div className="breadcrumbs"><span>{name}</span><strong>{t(options.find(item => item.id === view)?.title ?? 'Home')}</strong></div>
        <ThemeSwitch />
        <AccountMenu email={user.email} name={user.firstName + ' ' + user.lastName} role={t(roles[user.role])} />
      </header>
      <main className="main demo-main">
        {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
        {notice && <p className="notice" role="status">{t(notice)}</p>}
        {view === 'home' && <Dashboard label={platform ? t('Platform administrator') : name} name={user.firstName} cards={[
          ...(platform ? [{ title: 'Academies', value: data.academies.length, icon: Building2, detail: 'Manage budgets and access', action: () => navigate('billing') }] : []),
          { title: 'Students', value: data.accounts.filter(a => a.role === 'STUDENT').length, icon: Users, detail: 'Manage student accounts', action: () => { setRole('STUDENT'); navigate('users') } },
          { title: 'Teachers', value: data.accounts.filter(a => a.role === 'TEACHER').length, icon: Users, detail: 'Manage teachers', action: () => { setRole('TEACHER'); navigate('users') } },
          { title: 'Groups', value: groups, icon: UsersRound, detail: 'Organise active groups', action: () => navigate('groups') },
          { title: 'Attempts', value: usage?.totals.attempts, icon: ChartColumn, detail: 'Activity this month', action: () => navigate('usage') },
        ]}>
          {usage && <section className="surface demo-panel">
            <div className="catalog-header"><h2>{t('Spend this month')}</h2><button className="text-button" onClick={() => navigate('usage')}>{t('Usage')}</button></div>
            <strong>{eur(usage.totals.spendMicros / 1e6)} / {eur(usage.totals.budgetMicros / 1e6)}</strong>
            <progress aria-label={t('Spend this month')} value={usage.totals.spendMicros} max={usage.totals.budgetMicros || 1}/>
            {!platform && usage.totals.spendMicros >= usage.totals.budgetMicros * .85 &&
              <button className="text-button danger" onClick={() => navigate('usage')}>{t('Check budget')}</button>}
            {usage.academies.filter(item => item.active && item.usedMicros >= item.budgetMicros * .85).map(item =>
              <button key={item.id} className="text-button danger" onClick={() => {
                setAcademyPanel({ id: item.id, tab: 'Budget' }); navigate('billing')
              }}>{item.name} · {t('Check budget')}</button>)}
            {usage.academies.filter(item => item.active && !item.aiEnabled).map(item =>
              <button key={item.id} className="text-button" onClick={() => {
                setAcademyPanel({ id: item.id, tab: 'AI' }); navigate('billing')
              }}>{item.name} · {t('AI disabled. Review settings')}</button>)}
          </section>}
        </Dashboard>}
        {platform && view === 'billing' && <PlatformAcademies initial={academyPanel} onUpdate={() => {
          void api<Directory>('accounts').then(setData).catch(error => setProblem(message(error)))
        }} />}
        {view === 'usage' && <UsageInsights />}
        {platform && view === 'models' && <AdminModels />}
        {platform && view === 'openai' && <AdminBilling />}
        {view === 'account' && <WorkspaceAccount studentLocale={locale} mode="account" email={user.email} workspaceName={name} />}
        {view === 'groups' && <AdminGroups accounts={data.accounts} academies={data.academies} platform={platform} />}
        {view === 'users' && <>
          <section className="surface demo-panel">
            <div className="catalog-header"><h1>{t("Users")}</h1>
            <div className="demo-actions"><button type="button" className="btn btn-primary" disabled={busy}
              onClick={() => { setCreating(!creating); setEditing(undefined) }}>{creating ? t("Cancel") : t("Add user")}</button></div></div>
            <div className="demo-form catalog-filters">
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('Search by name or email')} aria-label={t('Search by name or email')}/>
              {platform && <select aria-label={t('Academy')} value={academyId} onChange={event => setAcademyId(event.target.value)}>
                <option value="">{t('All academies')}</option>{data.academies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
              <select aria-label={t('Role')} value={role} onChange={event => setRole(event.target.value)}>
                <option value="">{t('All roles')}</option>{Object.entries(roles).filter(([id]) => platform || id !== 'SUPER_ADMIN').map(([id, title]) => <option key={id} value={id}>{t(title)}</option>)}</select>
              <select aria-label={t('Level')} value={level} onChange={event => setLevel(event.target.value)}>
                <option value="">{t('All levels')}</option>{['b1','b2','c1'].map(id => <option key={id} value={id}>{id.toUpperCase()}</option>)}</select>
              <select aria-label={t('Status')} value={status} onChange={event => setStatus(event.target.value)}>
                <option value="">{t('All statuses')}</option><option value="active">{t('Active')}</option><option value="inactive">{t('Inactive')}</option></select>
            </div>
            <div className="catalog-header"><span role="status">{t('{n} results', { n: visible.length })}</span>
              <button className="text-button" onClick={() => { setQuery(''); setRole(''); setStatus(''); setLevel(''); setAcademyId('') }}>{t('Clear filters')}</button></div>
            <div className="demo-table-scroll"><table className="demo-table">
              <thead><tr>{['Name', 'Email', 'Role', 'Academy', 'Status', 'Action'].map(title => <th scope="col" key={title}>{t(title)}</th>)}</tr></thead>
              <tbody>{visible.map(account => <tr key={account.id}>
                <td data-label={t("Name")}>{account.first_name} {account.last_name}</td><td data-label={t("Email")}>{account.email}</td><td data-label={t("Role")}>{t(roles[account.role])}</td>
                <td data-label={t("Academy")}>{account.academy_name ?? t("Platform")}</td>
                <td data-label={t("Status")}>{account.active ? account.must_change_password ? t("Password change required") : t("Active") : t("Inactive")}{account.ai_blocked ? ' ' + t("· AI blocked") : ''}{account.parts_only ? ' ' + t("· Parts only") : ''}{account.role === 'STUDENT' || account.role === 'TEACHER' ? ' · ' + levelLabel(account.level) : ''}</td>
                <td data-label={t("Action")}>{canEdit(account) && <button type="button" className="btn btn-outline" disabled={busy}
                  onClick={() => { setEditing(account); setCreating(false) }}>{t("Manage")}</button>}</td>
              </tr>)}</tbody>
            </table></div>
          </section>
          {(creating || editing) && <Drawer busy={busy} title={editing ? editing.first_name + ' ' + editing.last_name : t('Add user')} onClose={() => { setEditing(undefined); setCreating(false) }}>
            {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
            {notice && <p className="notice" role="status">{t(notice)}</p>}
            <section className="surface demo-panel" key={editing?.id ?? 'new-account'}>
            {editing && <h2>{t('Edit account')}</h2>}
            <form className="demo-form" onSubmit={submitAccount}>
              <RequiredNote />
              <div className="demo-two-columns">
                <label><span className="field-label">{t("First name")}<Req /></span><input name="firstName" required maxLength={80} defaultValue={editing?.first_name} /></label>
                <label><span className="field-label">{t("Last name")}<Req /></span><input name="lastName" required maxLength={80} defaultValue={editing?.last_name} /></label>
                <label><span className="field-label">{t("Email")}<Req /></span><input name="email" required type="email" maxLength={254} defaultValue={editing?.email} /></label>
                {!editing && <>
                  {platform && <label><span className="field-label">{t("Academy")}<Req /></span><select name="academyId" required defaultValue="">
                    <option value="" disabled>{t("Choose an academy")}</option>
                    {data.academies.filter(item => item.active && item.id !== 'personal-workspace').map(item =>
                      <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select></label>}
                  <label><span className="field-label">{t("Role")}<Req /></span><select name="role" defaultValue={role && role !== 'SUPER_ADMIN' ? role : 'STUDENT'}>
                    <option value="STUDENT">{t("Student")}</option><option value="TEACHER">{t("Teacher")}</option>
                    {platform && <option value="ACADEMY_ADMIN">{t("Academy administrator")}</option>}
                  </select></label>
                  <label><span className="field-label">{t("Exam level")}</span><select name="level" defaultValue={level || 'b2'}>
                    <option value="b1">B1 Preliminary</option><option value="b2">B2 First</option><option value="c1">C1 Advanced</option>
                  </select></label>
                  <p>{t("A temporary password will be generated and sent by email.")}</p>
                </>}
              </div>
              <div className="demo-actions">
                <button type="submit" className="btn btn-primary" disabled={busy}>{editing ? t("Save account") : t("Create account")}</button>
                {editing && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
                  if (editing.active && !window.confirm(t("Deactivate this account and end its sessions?"))) return
                  void save({ action: 'status', userId: editing.id, active: !editing.active }, 'Account status updated.', true)
                }}>{editing.active ? t("Deactivate") : t("Reactivate")}</button>}
              </div>
            </form>
            {editing && <form className="demo-form" onSubmit={event => {
              event.preventDefault()
              if (!window.confirm(t("Reset this password and end the user’s sessions?"))) return
              void save({ action: 'reset', userId: editing.id }, 'Password reset. An access email was sent.', true)
            }}>
              <p>{t("A temporary password will be generated and sent by email.")}</p>
              <button type="submit" className="btn btn-outline" disabled={busy}>{t("Reset password")}</button>
            </form>}
            {editing && canEdit(editing) && <AccountControls key={editing.id} account={editing} busy={busy} onChange={(values, text, close) => void save(values, text, close)} />}
          </section></Drawer>}
        </>}
      </main>
    </div>
  </div>
}
