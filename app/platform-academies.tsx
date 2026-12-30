'use client'

import { Drawer, Filters } from './workspace-ui'
import { useStudentText } from './student-language'
import { useEffect, useState, type FormEvent } from 'react'
import type { platformAcademies } from '../lib/multiacademy/platform-admin'
import { eur } from '../lib/exam'
import { api, message } from './client'
import { Opt, Req, RequiredNote } from './admin-ui'
import AdminModels from './admin-models'
import UsageInsights from './usage-insights'
import type { academyAccounts } from '../lib/multiacademy/accounts'

type Overview = ReturnType<typeof platformAcademies>
type Academy = Overview['academies'][number]
type Account = ReturnType<typeof academyAccounts>['accounts'][number]
const roleNames: Record<string, string> = { ACADEMY_ADMIN: 'Academy administrator', TEACHER: 'Teacher', STUDENT: 'Student' }
const amount = (micros: number) => eur(micros / 1_000_000)
const moneyInput = (value: FormDataEntryValue | null) => Math.round(Number(value) * 100)

function profileFields(values: FormData) {
  return Object.fromEntries(['name', 'code', 'contactEmail', 'country', 'phone', 'address', 'notes'].map(key => [key, values.get(key)]))
}

function AcademyFields({ academy }: { academy?: Academy }) {
  const { t } = useStudentText()
  return <>
    <RequiredNote />
    <div className="demo-two-columns">
      <label><span className="field-label">{t("Name")}<Req /></span><input name="name" required maxLength={120} defaultValue={academy?.name} /></label>
      <label><span className="field-label">{t("Internal code")}<Req /></span><input name="code" required maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_\-]*" title={t("Letters, numbers, - and _. Must start with a letter or number.")} defaultValue={academy?.code} /></label>
      <label><span className="field-label">{t("Contact email")}<Req /></span><input name="contactEmail" required type="email" maxLength={254} defaultValue={academy?.contactEmail} /></label>
      <label><span className="field-label">{t("Country")}<Req /></span><input name="country" required maxLength={80} defaultValue={academy?.country} /></label>
      <label><span className="field-label">{t("Phone")}<Opt /></span><input name="phone" type="tel" maxLength={40} defaultValue={academy?.phone} /></label>
      <label><span className="field-label">{t("Address")}<Opt /></span><input name="address" maxLength={300} defaultValue={academy?.address} /></label>
    </div>
    <label><span className="field-label">{t("Internal notes")}<Opt /></span><textarea name="notes" maxLength={1500} rows={2} defaultValue={academy?.notes} /></label>
  </>
}

export default function PlatformAcademies({ onUpdate, initial }: { onUpdate: () => void; initial?: { id: string; tab: string } }) {
  const { t } = useStudentText()
  const [tab, setTab] = useState(initial?.tab ?? 'Details')
  const [step, setStep] = useState(0)
  const [search, setSearch] = useState('')
  const [data, setData] = useState<Overview>()
  const [selectedId, setSelectedId] = useState(initial?.id ?? '')
  const [creating, setCreating] = useState(false)
  const [createAdmin, setCreateAdmin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [people, setPeople] = useState<Account[]>()
  const selected = data?.academies.find(academy => academy.id === selectedId)
  const members = people?.filter(person => person.academy_id === selectedId) ?? []
  const sources = data?.academies.filter(academy => academy.id !== selectedId && academy.credential) ?? []

  useEffect(() => {
    let active = true
    void api<Overview>('platform').then(result => { if (active) setData(result) })
      .catch(error => { if (active) setProblem(message(error)) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!selectedId) return
    let active = true
    void api<{ accounts: Account[] }>('accounts').then(result => { if (active) setPeople(result.accounts) })
      .catch(error => { if (active) setProblem(message(error)) })
    return () => { active = false }
  }, [selectedId])

  async function setUserActive(person: Account, active: boolean) {
    if (!active && !window.confirm(t('Deactivate {name} and end their sessions?', { name: person.first_name + ' ' + person.last_name }))) return
    setBusy(true); setProblem(''); setNotice('')
    try {
      const result = await api<{ accounts: Account[] }>('accounts', 'POST', { action: 'status', userId: person.id, active })
      setPeople(result.accounts)
      setNotice(active ? t("Account reactivated.") : t("Account deactivated."))
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  async function deleteUser(person: Account) {
    if (!window.confirm(t('Delete {name} permanently? Their exams, recordings, notifications and teaching links are removed. Academy spending totals are kept.', { name: person.first_name + ' ' + person.last_name }))) return
    setBusy(true); setProblem(''); setNotice('')
    try {
      const result = await api<{ accounts: Account[] }>('accounts', 'POST', { action: 'delete', userId: person.id })
      setPeople(result.accounts)
      setNotice('User deleted.')
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  async function loadMonth(month: string) {
    if (!month) return
    setBusy(true)
    setProblem('')
    setNotice('')
    try { setData(await api<Overview>('platform?month=' + encodeURIComponent(month))) }
    catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  async function change(input: object, success: string, after?: (academyId: string) => void) {
    setBusy(true)
    setProblem('')
    setNotice('')
    try {
      const month = data?.month ? '?month=' + encodeURIComponent(data.month) : ''
      const result = await api<Overview & { academyId: string; emailSent?: boolean }>('platform' + month, 'POST', input)
      setData(result)
      setNotice(result.emailSent === false ? t('The account was updated, but the access email could not be sent. The old password no longer works. Reset the password to try again.') : success)
      after?.(result.academyId)
      onUpdate()
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!step) { setStep(1); return }
    const values = new FormData(form)
    void change({
      action: 'create', ...profileFields(values), monthlyBudgetCents: moneyInput(values.get('budget')),
      administrator: createAdmin ? {
        firstName: values.get('firstName'), lastName: values.get('lastName'),
        email: values.get('adminEmail'),
      } : null,
    }, createAdmin ? t("Academy and administrator created. An access email was sent.") : t("Academy created."), academyId => {
      form.reset()
      setCreating(false)
      setCreateAdmin(false)
      setSelectedId(academyId)
    })
  }

  return <>
    {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
    {notice && <p className="notice" role="status">{t(notice)}</p>}
    <section className="surface demo-panel" aria-busy={!data && !problem}>
      <h2>{t("Academies & Billing")}</h2>
      <div className="demo-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !data} onClick={() => {
          setStep(0)
          setTab('Details')
          setCreating(!creating)
          setSelectedId('')
          setProblem('')
          setNotice('')
        }}>{creating ? t("Cancel") : t("Add academy")}</button>
        {data && <label>{t("Usage month")} <input type="month" value={data.month} disabled={busy} onChange={event => void loadMonth(event.target.value)} /></label>}
      </div>
      <div className="demo-form"><input type="search" value={search} aria-label={t('Find an academy')} placeholder={t('Find an academy')} onChange={event => setSearch(event.target.value)} /></div>
      {!data && !problem && <p>{t("Loading academies…")}</p>}
      {data && <div className="demo-table-scroll"><table className="demo-table">
        <thead><tr>{['Academy', 'Status', 'API key', 'Monthly budget', 'Recorded spend', 'Available', 'Action']
          .map(heading => <th key={heading} scope="col">{t(heading)}</th>)}</tr></thead>
        <tbody>{data.academies.filter(item => (item.name + ' ' + item.code).toLowerCase().includes(search.trim().toLowerCase())).map(academy => <tr key={academy.id}>
          <td data-label={t("Academy")}>{academy.name}<br /><small>{academy.code}</small></td>
          <td data-label={t("Status")}>{academy.active ? t("Active") : t("Suspended")}</td>
          <td data-label={t("API key")}>{academy.credential ? (academy.credential.active ? t("Enabled") : t("Disabled")) + ' · ••••' + academy.credential.lastFour : t("Not configured")}</td>
          <td data-label={t("Monthly budget")}>{amount(academy.monthlyBudgetMicros)}</td><td data-label={t("Recorded spend")}>{amount(academy.usedMicros)}</td>
          <td data-label={t("Available")} className={academy.remainingMicros <= academy.monthlyBudgetMicros * .15 ? 'danger' : ''}>{amount(academy.remainingMicros)}</td>
          <td data-label={t("Action")}><button className="btn btn-outline" type="button" disabled={busy} aria-pressed={selectedId === academy.id} onClick={() => {
            setCreating(false)
            setTab('Details')
            setSelectedId(academy.id)
            setProblem('')
            setNotice('')
          }}>{t("Manage")}</button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    {creating && <Drawer title={t('Add academy')} busy={busy} onClose={() => setCreating(false)}>
      {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
      <h3>{step === 0 ? t('1. Academy details') : t('2. Budget and administrator')}</h3>
      <form className="demo-form" onSubmit={create}>
        <div hidden={step !== 0}><div className="demo-form"><AcademyFields /></div></div>
        {step === 1 && <>
        <label><span className="field-label">{t("Monthly budget (€)")}<Req /></span><input name="budget" type="number" min={0} max={1_000_000} step="0.01" required defaultValue="0" /></label>
        <label className="demo-check"><input type="checkbox" checked={createAdmin} onChange={event => setCreateAdmin(event.target.checked)} />{t("Create the first academy administrator")} <Opt /></label>
        {createAdmin && <div className="demo-two-columns">
          <label><span className="field-label">{t("First name")}<Req /></span><input name="firstName" required maxLength={80} /></label>
          <label><span className="field-label">{t("Last name")}<Req /></span><input name="lastName" required maxLength={80} /></label>
          <label><span className="field-label">{t("Administrator email")}<Req /></span><input name="adminEmail" type="email" required maxLength={254} /></label>
          <p>{t("A temporary password will be generated and sent by email.")}</p>
        </div>}
        <button className="btn btn-outline" type="button" disabled={busy} onClick={() => setStep(0)}>{t('Back')}</button>
        </>}
        <button className="btn btn-primary" type="submit" disabled={busy}>{t(step ? 'Create academy' : 'Next')}</button>
      </form>
    </Drawer>}
    {selected && <Drawer title={selected.name} busy={busy} onClose={() => setSelectedId('')}>
      <Filters options={['Details', 'Users', 'Budget', 'AI', 'Usage']} selected={tab} onChange={setTab}/>
      {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
      {notice && <p className="notice" role="status">{t(notice)}</p>}
      {tab === 'Details' && <section className="surface demo-panel">
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          void change({ action: 'edit', academyId: selected.id, ...profileFields(new FormData(event.currentTarget)) }, 'Academy details saved.')
        }}>
          <AcademyFields academy={selected} />
          <div className="demo-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>{t("Save details")}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
              if (selected.active && !window.confirm(t("Suspend") + ' ' + selected.name + t("? Its active sessions will end."))) return
              void change({ action: 'status', academyId: selected.id, active: !selected.active }, 'Academy status updated.')
            }}>{selected.active ? t("Suspend academy") : t("Reactivate academy")}</button>
          </div>
        </form>
      </section>}
      {tab === 'AI' && <section className="surface demo-panel">
        <h2>{t("OpenAI API key")}</h2>
        <p>{selected.credential ? `••••${selected.credential.lastFour} · ${selected.credential.active ? t("Enabled") : t("Disabled")} · Updated ${new Date(selected.credential.updatedAt).toLocaleDateString('en-GB')}` : t("No API key assigned.")}</p>
        <p>{t("Keys are encrypted on this computer. Each academy uses its assigned key and its own budget.")}</p>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const form = event.currentTarget
          const key = new FormData(form).get('key')
          void change({ action: 'credential-save', academyId: selected.id, key }, 'API key saved.', () => form.reset())
        }}>
          <label><span className="field-label">{selected.credential ? t("Replacement API key") : t("New API key")}<Req /></span>
            <input name="key" type="password" required minLength={19} maxLength={515} placeholder="sk-…" autoComplete="off" spellCheck={false} />
          </label>
          <div className="demo-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>{t("Save key")}</button>
            {selected.credential && <>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void change({
                action: 'credential-status', academyId: selected.id, active: !selected.credential?.active,
              }, 'API key status updated.')}>{selected.credential.active ? t("Disable key") : t("Enable key")}</button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
                if (!window.confirm(t("Remove this academy’s API key association?"))) return
                void change({ action: 'credential-remove', academyId: selected.id }, 'API key association removed.')
              }}>{t("Remove association")}</button>
            </>}
          </div>
        </form>
        {!!sources.length && <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const sourceAcademyId = new FormData(event.currentTarget).get('source')
          void change({ action: 'credential-share', academyId: selected.id, sourceAcademyId }, 'Existing API key assigned.')
        }}>
          <label>{t("Use a key from another academy")}
            <select name="source" required defaultValue="">
              <option value="" disabled>{t("Choose an academy")}</option>
              {sources.map(source => <option key={source.id} value={source.id}>{source.name} · ••••{source.credential?.lastFour}</option>)}
            </select>
          </label>
          <button type="submit" className="btn btn-outline" disabled={busy}>{t("Assign existing key")}</button>
        </form>}
      </section>}
      {tab === 'Budget' && <section className="surface demo-panel">
        <h2>{t("Budget & usage")}</h2>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          void change({ action: 'budget', academyId: selected.id, monthlyBudgetCents: moneyInput(values.get('budget')) }, 'Monthly budget updated.')
        }}>
          <label><span className="field-label">{t("Monthly budget (€)")}<Req /></span>
            <input name="budget" type="number" min={0} max={1_000_000} step="0.01" required defaultValue={(selected.monthlyBudgetMicros / 1e6).toFixed(2)} />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy}>{t("Save budget")}</button>
        </form>
        <p>{t("Recorded spend for")} {data?.month}: <strong>{amount(selected.usedMicros)}</strong> {t("· Available:")} <strong>{amount(selected.remainingMicros)}</strong></p>
        <p>{t("Tracked AI usage:")} {amount(selected.providerMicros)} {t("· Manual expenses:")} {amount(selected.manualMicros)} {t("· Reserved for active requests:")} {amount(selected.reservedMicros)}</p>
        <p>{t("Record only charges that are missing from tracked AI usage, to avoid counting the same expense twice.")}</p>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const form = event.currentTarget
          const values = new FormData(form)
          void change({ action: 'expense-add', academyId: selected.id, amountCents: moneyInput(values.get('amount')),
            date: values.get('date'), description: values.get('description') }, 'Expense recorded. Select its month to see it in the ledger.', () => form.reset())
        }}>
          <div className="demo-two-columns">
            <label><span className="field-label">{t("Expense date")}<Req /></span><input required name="date" type="date" defaultValue={data?.month + '-01'} key={data?.month} /></label>
            <label><span className="field-label">{t("Amount (€)")}<Req /></span><input name="amount" type="number" min="0.01" max={1_000_000} step="0.01" required /></label>
          </div>
          <label><span className="field-label">{t("Description")}<Req /></span><input name="description" maxLength={300} required /></label>
          <button className="btn btn-outline" type="submit" disabled={busy}>{t("Record expense")}</button>
        </form>
        {selected.expenses.length > 0 && <div className="demo-table-scroll"><table className="demo-table">
          <thead><tr><th>{t("Date")}</th><th>{t("Description")}</th><th>{t("Amount")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>{selected.expenses.map(expense => <tr key={expense.id}>
            <td data-label={t("Date")}>{expense.expense_date}</td><td data-label={t("Description")}>{expense.description}</td><td data-label={t("Amount")}>{amount(expense.amount_micros)}</td>
            <td data-label={t("Status")}>{expense.voided_at ? t("Voided") : <button className="btn btn-outline" type="button" disabled={busy} onClick={() => {
              if (!window.confirm(t("Void this expense? Its record will be kept for reference."))) return
              void change({ action: 'expense-void', academyId: selected.id, expenseId: expense.id }, 'Expense voided.')
            }}>{t("Void expense")}</button>}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>}
      {tab === 'Users' && <section className="surface demo-panel">
        <h2>{t("Users in")} {selected.name}</h2>
        <p className="insight-note">{t("Deactivate an account before deleting it. Deleting removes that person’s exams, recordings, notifications and teaching links. Spending is kept in the academy totals.")}</p>
        {!people && !problem && <p>{t("Loading users…")}</p>}
        {people && <div className="demo-table-scroll"><table className="demo-table">
          <thead><tr>{['Name', 'Email', 'Role', 'Status', 'Actions'].map(heading => <th key={heading} scope="col">{t(heading)}</th>)}</tr></thead>
          <tbody>{members.map(person => <tr key={person.id}>
            <td data-label={t("Name")}>{person.first_name} {person.last_name}</td>
            <td data-label={t("Email")}>{person.email}</td>
            <td data-label={t("Role")}>{t(roleNames[person.role] ?? person.role)}</td>
            <td data-label={t("Status")}>{person.active ? (person.must_change_password ? t("Password change required") : t("Active")) : t("Inactive")}</td>
            <td data-label={t("Actions")}><div className="inline-actions">
              {person.active
                ? <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void setUserActive(person, false)}>{t("Deactivate")}</button>
                : <>
                  <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void setUserActive(person, true)}>{t("Reactivate")}</button>
                  <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void deleteUser(person)}>{t("Delete")}</button>
                </>}
            </div></td>
          </tr>)}</tbody>
        </table></div>}
        {people && !members.length && <p className="insight-note">{t("No users in this academy yet.")}</p>}
      </section>}
      {tab === 'Usage' && <section className="surface demo-panel">
        <h2>{t("Usage")}</h2>
        <UsageInsights academyId={selected.id} />
      </section>}
      {tab === 'AI' && <AdminModels academyId={selected.id} academyName={selected.name} />}
    </Drawer>}
  </>
}
