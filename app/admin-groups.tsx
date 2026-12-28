'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Trash2, UserMinus, UserPlus } from 'lucide-react'
import type { academyAccounts } from '../lib/multiacademy/accounts'
import type { academyGroups } from '../lib/multiacademy/teaching'
import { Req, RequiredNote } from './admin-ui'
import { api, message } from './client'

type Groups = ReturnType<typeof academyGroups>
type Group = Groups['groups'][number]
type Accounts = ReturnType<typeof academyAccounts>['accounts']

/** Administrators put students in groups with one or more teachers. A teacher sees every student they share a group with. */
export default function AdminGroups({ accounts, academies, platform }: { accounts: Accounts; academies: { id: string; name: string; active: number }[]; platform: boolean }) {
  const usable = academies.filter(item => item.active && item.id !== 'personal-workspace')
  const [academy, setAcademy] = useState(usable[0]?.id ?? '')
  const [data, setData] = useState<Groups>()
  const [selected, setSelected] = useState('')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const query = platform && academy ? '?academy=' + encodeURIComponent(academy) : ''

  const load = useCallback(async () => {
    try { setData(await api<Groups>('groups' + query)) } catch (error) { setProblem(message(error)) }
  }, [query])
  useEffect(() => { void load() }, [load])

  async function change(values: object, text: string) {
    setBusy(true); setProblem(''); setNotice('')
    try { setData(await api<Groups>('groups' + query, 'POST', values)); setNotice(text); return true }
    catch (error) { setProblem(message(error)); return false }
    finally { setBusy(false) }
  }

  const here = (account: Accounts[number]) => account.active && (!platform || account.academy_id === academy)
  const teachers = accounts.filter(account => account.role === 'TEACHER' && here(account))
  const students = accounts.filter(account => account.role === 'STUDENT' && here(account))
  const group = data?.groups.find(item => item.id === selected)

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const picked = (name: string) => values.getAll(name).map(String)
    if (await change({
      action: 'create', name: values.get('name'), level: values.get('level') ?? '', academicYear: values.get('year') ?? '',
      teacherIds: picked('teachers'), studentIds: picked('students'),
    }, 'Group created.')) { form.reset(); setCreating(false) }
  }

  return <section className="surface demo-panel" aria-busy={!data && !problem}>
    <h1>Groups</h1>
    <p>Put students in a group with a teacher. Teachers see everything the students in their groups do, can generate exams and send them to them.</p>
    {problem && <p className="notice notice-error" role="alert">{problem}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="demo-actions">
      {platform && <label>Academy <select value={academy} onChange={event => { setAcademy(event.target.value); setSelected('') }}>
        {usable.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <button type="button" className="btn btn-primary" disabled={busy || !academy && platform} onClick={() => { setCreating(!creating); setSelected('') }}>{creating ? 'Cancel' : 'New group'}</button>
    </div>

    {creating && <form className="demo-form" onSubmit={event => void create(event)}>
      <RequiredNote />
      <div className="demo-two-columns">
        <label><span className="field-label">Group name<Req /></span><input name="name" required maxLength={80} placeholder="B2 evening class" /></label>
        <label>Level<input name="level" maxLength={40} placeholder="B2" /></label>
        <label>Academic year<input name="year" maxLength={20} placeholder="2026/27" /></label>
      </div>
      <fieldset><legend>Teachers</legend>{teachers.length ? teachers.map(item => <label className="demo-check" key={item.id}>
        <input type="checkbox" name="teachers" value={item.id} />{item.first_name} {item.last_name}</label>) : <p>No active teachers yet. Add them in Users.</p>}</fieldset>
      <fieldset><legend>Students</legend>{students.length ? students.map(item => <label className="demo-check" key={item.id}>
        <input type="checkbox" name="students" value={item.id} />{item.first_name} {item.last_name}</label>) : <p>No active students yet. Add them in Users.</p>}</fieldset>
      <button type="submit" className="btn btn-primary" disabled={busy}>Create group</button>
    </form>}

    {!data && !problem && <p>Loading groups…</p>}
    {data && !data.groups.length && !creating && <p>No groups yet.</p>}
    {data && data.groups.length > 0 && <div className="demo-table-scroll"><table className="demo-table">
      <thead><tr>{['Group', 'Teachers', 'Students', 'Status', 'Action'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
      <tbody>{data.groups.map(item => <tr key={item.id}>
        <td>{item.name}<br /><small>{[item.level, item.academicYear].filter(Boolean).join(' · ')}</small></td>
        <td>{item.teachers.map(person => person.name).join(', ') || '—'}</td>
        <td>{item.students.length}</td><td>{item.active ? 'Active' : 'Inactive'}</td>
        <td><button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setSelected(selected === item.id ? '' : item.id); setCreating(false) }}>{selected === item.id ? 'Close' : 'Manage'}</button></td>
      </tr>)}</tbody>
    </table></div>}

    {group && <Manage key={group.id} group={group} teachers={teachers} students={students} busy={busy} change={change} onDeleted={() => setSelected('')} />}
  </section>
}

function Manage({ group, teachers, students, busy, change, onDeleted }: {
  group: Group; teachers: Accounts; students: Accounts; busy: boolean
  change: (values: object, text: string) => Promise<boolean>; onDeleted: () => void
}) {
  const inside = new Set([...group.teachers, ...group.students].map(item => item.id))
  const addable = [...teachers, ...students].filter(item => !inside.has(item.id))
  const member = (person: Group['teachers'][number], role: string) => <li key={person.id}>
    {person.name} <small>{role}{person.active ? '' : ' · inactive'}</small>{' '}
    <button type="button" className="icon-button" aria-label={'Remove ' + person.name} disabled={busy}
      onClick={() => void change({ action: 'remove', groupId: group.id, userId: person.id }, person.name + ' removed from the group.')}><UserMinus size={16} /></button></li>
  return <div className="demo-form">
    <h2>{group.name}</h2>
    <form className="demo-form" onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
      void change({ action: 'edit', groupId: group.id, name: values.get('name'), level: values.get('level') ?? '', academicYear: values.get('year') ?? '', description: group.description }, 'Group updated.')
    }}>
      <div className="demo-two-columns">
        <label><span className="field-label">Name<Req /></span><input name="name" required maxLength={80} defaultValue={group.name} /></label>
        <label>Level<input name="level" maxLength={40} defaultValue={group.level} /></label>
        <label>Academic year<input name="year" maxLength={20} defaultValue={group.academicYear} /></label>
      </div>
      <button type="submit" className="btn btn-outline" disabled={busy}>Save details</button>
    </form>
    <div className="demo-two-columns">
      <div><h3>Teachers</h3><ul>{group.teachers.length ? group.teachers.map(item => member(item, 'Teacher')) : <li>None. A group without a teacher cannot be seen by anyone.</li>}</ul></div>
      <div><h3>Students ({group.students.length})</h3><ul>{group.students.length ? group.students.map(item => member(item, 'Student')) : <li>None yet.</li>}</ul></div>
    </div>
    <form className="demo-actions" onSubmit={event => {
      event.preventDefault()
      const userId = String(new FormData(event.currentTarget).get('user') ?? '')
      if (userId) void change({ action: 'add', groupId: group.id, userId }, 'Added to the group.')
    }}>
      <label>Add a person <select name="user" defaultValue="">
        <option value="" disabled>Choose a teacher or student</option>
        {addable.map(item => <option key={item.id} value={item.id}>{item.first_name} {item.last_name} · {item.role === 'TEACHER' ? 'Teacher' : 'Student'}</option>)}
      </select></label>
      <button type="submit" className="btn btn-outline" disabled={busy || !addable.length}><UserPlus size={16} /> Add</button>
    </form>
    <div className="demo-actions">
      <button type="button" className="btn btn-outline" disabled={busy}
        onClick={() => void change({ action: 'status', groupId: group.id, active: !group.active }, group.active ? 'Group paused. Teachers no longer see its students through it.' : 'Group reactivated.')}>
        {group.active ? 'Pause group' : 'Reactivate group'}</button>
      <button type="button" className="btn btn-outline" disabled={busy} onClick={() => {
        if (!window.confirm('Delete this group? Students and teachers keep their accounts and their work.')) return
        void change({ action: 'delete', groupId: group.id }, 'Group deleted.').then(done => { if (done) onDeleted() })
      }}><Trash2 size={16} /> Delete group</button>
    </div>
  </div>
}
