'use client'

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
  return <>
    <RequiredNote />
    <div className="demo-two-columns">
      <label><span className="field-label">Name<Req /></span><input name="name" required maxLength={120} defaultValue={academy?.name} /></label>
      <label><span className="field-label">Internal code<Req /></span><input name="code" required maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_\-]*" title="Letters, numbers, - and _. Must start with a letter or number." defaultValue={academy?.code} /></label>
      <label><span className="field-label">Contact email<Req /></span><input name="contactEmail" required type="email" maxLength={254} defaultValue={academy?.contactEmail} /></label>
      <label><span className="field-label">Country<Req /></span><input name="country" required maxLength={80} defaultValue={academy?.country} /></label>
      <label><span className="field-label">Phone<Opt /></span><input name="phone" type="tel" maxLength={40} defaultValue={academy?.phone} /></label>
      <label><span className="field-label">Address<Opt /></span><input name="address" maxLength={300} defaultValue={academy?.address} /></label>
    </div>
    <label><span className="field-label">Internal notes<Opt /></span><textarea name="notes" maxLength={1500} rows={2} defaultValue={academy?.notes} /></label>
  </>
}

export default function PlatformAcademies({ onUpdate }: { onUpdate: () => void }) {
  const [data, setData] = useState<Overview>()
  const [selectedId, setSelectedId] = useState('')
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
    if (!active && !window.confirm(`Deactivate ${person.first_name} ${person.last_name} and end their sessions?`)) return
    setBusy(true); setProblem(''); setNotice('')
    try {
      const result = await api<{ accounts: Account[] }>('accounts', 'POST', { action: 'status', userId: person.id, active })
      setPeople(result.accounts)
      setNotice(active ? 'Account reactivated.' : 'Account deactivated.')
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  async function deleteUser(person: Account) {
    if (!window.confirm(`Delete ${person.first_name} ${person.last_name} permanently? Their exams, recordings, notifications and teaching links are removed. Academy spending totals are kept.`)) return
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
      const result = await api<Overview & { academyId: string }>('platform' + month, 'POST', input)
      setData(result)
      setNotice(success)
      after?.(result.academyId)
      onUpdate()
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    void change({
      action: 'create', ...profileFields(values), monthlyBudgetCents: moneyInput(values.get('budget')),
      administrator: createAdmin ? {
        firstName: values.get('firstName'), lastName: values.get('lastName'),
        email: values.get('adminEmail'), password: values.get('password'),
      } : null,
    }, createAdmin ? 'Academy and administrator created. The administrator must change the temporary password on first sign-in.' : 'Academy created.', academyId => {
      form.reset()
      setCreating(false)
      setCreateAdmin(false)
      setSelectedId(academyId)
    })
  }

  return <>
    {problem && <p className="notice notice-error" role="alert">{problem}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <section className="surface demo-panel" aria-busy={!data && !problem}>
      <h2>Academies &amp; Billing</h2>
      <div className="demo-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !data} onClick={() => {
          setCreating(!creating)
          setSelectedId('')
          setProblem('')
          setNotice('')
        }}>{creating ? 'Cancel' : 'Add academy'}</button>
        {data && <label>Usage month <input type="month" value={data.month} disabled={busy} onChange={event => void loadMonth(event.target.value)} /></label>}
      </div>
      {!data && !problem && <p>Loading academies…</p>}
      {data && <div className="demo-table-scroll"><table className="demo-table">
        <thead><tr>{['Academy', 'Status', 'API key', 'Monthly budget', 'Recorded spend', 'Available', 'Action']
          .map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
        <tbody>{data.academies.map(academy => <tr key={academy.id}>
          <td>{academy.name}<br /><small>{academy.code}</small></td>
          <td>{academy.active ? 'Active' : 'Suspended'}</td>
          <td>{academy.credential ? (academy.credential.active ? 'Enabled' : 'Disabled') + ' · ••••' + academy.credential.lastFour : 'Not configured'}</td>
          <td>{amount(academy.monthlyBudgetMicros)}</td><td>{amount(academy.usedMicros)}</td>
          <td>{amount(academy.remainingMicros)}</td>
          <td><button className="btn btn-outline" type="button" disabled={busy} aria-pressed={selectedId === academy.id} onClick={() => {
            setCreating(false)
            setSelectedId(academy.id)
            setProblem('')
            setNotice('')
          }}>Manage</button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    {creating && <section className="surface demo-panel">
      <h2>Add academy</h2>
      <form className="demo-form" onSubmit={create}>
        <AcademyFields />
        <label><span className="field-label">Monthly budget (€)<Req /></span><input name="budget" type="number" min={0} max={1_000_000} step="0.01" required defaultValue="0" /></label>
        <label className="demo-check"><input type="checkbox" checked={createAdmin} onChange={event => setCreateAdmin(event.target.checked)} />Create the first academy administrator <Opt /></label>
        {createAdmin && <div className="demo-two-columns">
          <label><span className="field-label">First name<Req /></span><input name="firstName" required maxLength={80} /></label>
          <label><span className="field-label">Last name<Req /></span><input name="lastName" required maxLength={80} /></label>
          <label><span className="field-label">Administrator email<Req /></span><input name="adminEmail" type="email" required maxLength={254} /></label>
          <label><span className="field-label">Temporary password<Req /></span><input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={256} /></label>
        </div>}
        <button className="btn btn-primary" type="submit" disabled={busy}>Create academy</button>
      </form>
    </section>}
    {selected && <div className="demo-main" key={selected.id}>
      <section className="surface demo-panel">
        <h2>{selected.name}</h2>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          void change({ action: 'edit', academyId: selected.id, ...profileFields(new FormData(event.currentTarget)) }, 'Academy details saved.')
        }}>
          <AcademyFields academy={selected} />
          <div className="demo-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>Save details</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
              if (selected.active && !window.confirm('Suspend ' + selected.name + '? Its active sessions will end.')) return
              void change({ action: 'status', academyId: selected.id, active: !selected.active }, 'Academy status updated.')
            }}>{selected.active ? 'Suspend academy' : 'Reactivate academy'}</button>
          </div>
        </form>
      </section>
      <section className="surface demo-panel">
        <h2>OpenAI API key</h2>
        <p>{selected.credential ? `••••${selected.credential.lastFour} · ${selected.credential.active ? 'Enabled' : 'Disabled'} · Updated ${new Date(selected.credential.updatedAt).toLocaleDateString('en-GB')}` : 'No API key assigned.'}</p>
        <p>Keys are encrypted on this computer. Each academy uses its assigned key and its own budget.</p>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const form = event.currentTarget
          const key = new FormData(form).get('key')
          void change({ action: 'credential-save', academyId: selected.id, key }, 'API key saved.', () => form.reset())
        }}>
          <label><span className="field-label">{selected.credential ? 'Replacement API key' : 'New API key'}<Req /></span>
            <input name="key" type="password" required minLength={19} maxLength={515} placeholder="sk-…" autoComplete="off" spellCheck={false} />
          </label>
          <div className="demo-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>Save key</button>
            {selected.credential && <>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void change({
                action: 'credential-status', academyId: selected.id, active: !selected.credential?.active,
              }, 'API key status updated.')}>{selected.credential.active ? 'Disable key' : 'Enable key'}</button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
                if (!window.confirm('Remove this academy’s API key association?')) return
                void change({ action: 'credential-remove', academyId: selected.id }, 'API key association removed.')
              }}>Remove association</button>
            </>}
          </div>
        </form>
        {!!sources.length && <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const sourceAcademyId = new FormData(event.currentTarget).get('source')
          void change({ action: 'credential-share', academyId: selected.id, sourceAcademyId }, 'Existing API key assigned.')
        }}>
          <label>Use a key from another academy
            <select name="source" required defaultValue="">
              <option value="" disabled>Choose an academy</option>
              {sources.map(source => <option key={source.id} value={source.id}>{source.name} · ••••{source.credential?.lastFour}</option>)}
            </select>
          </label>
          <button type="submit" className="btn btn-outline" disabled={busy}>Assign existing key</button>
        </form>}
      </section>
      <section className="surface demo-panel">
        <h2>Budget &amp; usage</h2>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          void change({ action: 'budget', academyId: selected.id, monthlyBudgetCents: moneyInput(values.get('budget')) }, 'Monthly budget updated.')
        }}>
          <label><span className="field-label">Monthly budget (€)<Req /></span>
            <input name="budget" type="number" min={0} max={1_000_000} step="0.01" required defaultValue={(selected.monthlyBudgetMicros / 1e6).toFixed(2)} />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy}>Save budget</button>
        </form>
        <p>Recorded spend for {data?.month}: <strong>{amount(selected.usedMicros)}</strong> · Available: <strong>{amount(selected.remainingMicros)}</strong></p>
        <p>Tracked AI usage: {amount(selected.providerMicros)} · Manual expenses: {amount(selected.manualMicros)} · Reserved for active requests: {amount(selected.reservedMicros)}</p>
        <p>Record only charges that are missing from tracked AI usage, to avoid counting the same expense twice.</p>
        <form className="demo-form" onSubmit={event => {
          event.preventDefault()
          const form = event.currentTarget
          const values = new FormData(form)
          void change({ action: 'expense-add', academyId: selected.id, amountCents: moneyInput(values.get('amount')),
            date: values.get('date'), description: values.get('description') }, 'Expense recorded. Select its month to see it in the ledger.', () => form.reset())
        }}>
          <div className="demo-two-columns">
            <label><span className="field-label">Expense date<Req /></span><input required name="date" type="date" defaultValue={data?.month + '-01'} key={data?.month} /></label>
            <label><span className="field-label">Amount (€)<Req /></span><input name="amount" type="number" min="0.01" max={1_000_000} step="0.01" required /></label>
          </div>
          <label><span className="field-label">Description<Req /></span><input name="description" maxLength={300} required /></label>
          <button className="btn btn-outline" type="submit" disabled={busy}>Record expense</button>
        </form>
        {selected.expenses.length > 0 && <div className="demo-table-scroll"><table className="demo-table">
          <thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>{selected.expenses.map(expense => <tr key={expense.id}>
            <td>{expense.expense_date}</td><td>{expense.description}</td><td>{amount(expense.amount_micros)}</td>
            <td>{expense.voided_at ? 'Voided' : <button className="btn btn-outline" type="button" disabled={busy} onClick={() => {
              if (!window.confirm('Void this expense? Its record will be kept for reference.')) return
              void change({ action: 'expense-void', academyId: selected.id, expenseId: expense.id }, 'Expense voided.')
            }}>Void expense</button>}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <section className="surface demo-panel">
        <h2>Users in {selected.name}</h2>
        <p className="insight-note">Deactivate an account before deleting it. Deleting removes that person’s exams, recordings, notifications and teaching links. Spending is kept in the academy totals.</p>
        {!people && !problem && <p>Loading users…</p>}
        {people && <div className="demo-table-scroll"><table className="demo-table">
          <thead><tr>{['Name', 'Email', 'Role', 'Status', 'Actions'].map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{members.map(person => <tr key={person.id}>
            <td>{person.first_name} {person.last_name}</td>
            <td>{person.email}</td>
            <td>{roleNames[person.role] ?? person.role}</td>
            <td>{person.active ? (person.must_change_password ? 'Password change required' : 'Active') : 'Inactive'}</td>
            <td><div className="inline-actions">
              {person.active
                ? <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void setUserActive(person, false)}>Deactivate</button>
                : <>
                  <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void setUserActive(person, true)}>Reactivate</button>
                  <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void deleteUser(person)}>Delete</button>
                </>}
            </div></td>
          </tr>)}</tbody>
        </table></div>}
        {people && !members.length && <p className="insight-note">No users in this academy yet.</p>}
      </section>
      <section className="surface demo-panel">
        <h2>Usage</h2>
        <UsageInsights academyId={selected.id} />
      </section>
      <AdminModels academyId={selected.id} academyName={selected.name} />
    </div>}
  </>
}
