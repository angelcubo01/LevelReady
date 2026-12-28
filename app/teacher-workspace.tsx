'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ClipboardCheck, GraduationCap, LayoutGrid, Send, Settings, Sparkles } from 'lucide-react'
import type { teacherOverview, sentList, sharedLibrary } from '../lib/multiacademy/teaching'
import { levelLabel } from './level-label'
import type { Attempt, Run, Report } from '../lib/exam'
import { PAPERS } from '../lib/exam'
import type { Identity } from '../lib/multiacademy/auth'
import B2Ready from './levelready'
import ThemeSwitch from './theme-switch'
import AccountMenu from './account-menu'
import WorkspaceAccount from './workspace-account'
import { ScoreStrip } from './report'
import { Req } from './admin-ui'
import { api, message } from './client'

type Overview = ReturnType<typeof teacherOverview>
type Sent = ReturnType<typeof sentList>
type StudentRuns = { student: { id: string; name: string }; runs: Run[] }
type Detail = { attempt: Attempt; awaitingMarks: boolean }
type View = 'students' | 'marking' | 'send' | 'sent' | 'practice' | 'account'

const nav: { id: View; title: string; icon: typeof GraduationCap }[] = [
  { id: 'students', title: 'My students', icon: GraduationCap },
  { id: 'marking', title: 'To mark', icon: ClipboardCheck },
  { id: 'send', title: 'Send an exam', icon: Send },
  { id: 'sent', title: 'Sent exams', icon: LayoutGrid },
  { id: 'practice', title: 'My exams', icon: Sparkles },
  { id: 'account', title: 'My Account', icon: Settings },
]
/** The student owns their recordings, so a teacher plays them through the student. */
const forStudent = (student: string, url: string) => url.replace('/api/assets/', '/api/teaching/' + student + '/assets/')
const when = (value: string) => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export default function TeacherWorkspace({ user, academy }: { user: Identity; academy: string }) {
  const [view, setView] = useState<View>('students')
  const [data, setData] = useState<Overview>()
  const [sent, setSent] = useState<Sent>([])
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [menu, setMenu] = useState(false)
  const [student, setStudent] = useState('')
  const [reviewing, setReviewing] = useState<{ student: string; attempt: string }>()

  const load = useCallback(async () => {
    try { setData(await api<Overview>('teaching')); setSent(await api<Sent>('teaching/sent')) }
    catch (error) { setProblem(message(error)) }
  }, [])
  useEffect(() => { void load() }, [load])
  const pending = data?.reviews.length ?? 0
  const go = (next: View) => { setView(next); setMenu(false); setProblem(''); setNotice(''); setStudent(''); setReviewing(undefined) }

  // The teacher's own library is the regular practice app: they generate exams there and send them from here.
  if (view === 'practice') return <div>
    <button type="button" className="btn btn-outline teacher-back" onClick={() => go('students')}>← Back to my students</button>
    <B2Ready teacher personalEmail={user.email} workspaceName={academy} displayName={user.firstName + ' ' + user.lastName} />
  </div>

  return <div className="shell">
    <aside className={'sidebar' + (menu ? ' sidebar-open' : '')}>
      <a className="brand" href="/"><img src="/levelready.svg" width={46} height={46} alt="" /><span>LevelReady</span></a>
      <nav aria-label="Teacher">{nav.map(({ id, title, icon: Icon }) =>
        <button key={id} type="button" className={'nav-link' + (view === id ? ' selected' : '')} aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
          <Icon size={18} />{title}{id === 'marking' && pending > 0 && <span className="pill">{pending}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><p>{user.firstName} {user.lastName}</p><small>Teacher · {academy}</small></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle icon-button" aria-label="Toggle navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}><LayoutGrid size={21} /></button>
        <div className="breadcrumbs"><span>{academy}</span><strong>{nav.find(item => item.id === view)?.title}</strong></div>
        <ThemeSwitch />
        <AccountMenu email={user.email} name={user.firstName + ' ' + user.lastName} role="Teacher" />
      </header>
      <main className="main demo-main">
        {problem && <p className="notice notice-error" role="alert">{problem}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {view === 'account' && <WorkspaceAccount mode="account" email={user.email} workspaceName={academy} />}
        {data && view === 'students' && !student && <Students data={data} onOpen={setStudent} />}
        {data && view === 'students' && student && <StudentView key={student} id={student} onBack={() => setStudent('')} aiAvailable={data.aiAvailable}
          onChanged={() => void load()} onProblem={setProblem} />}
        {data && view === 'marking' && !reviewing && <Marking data={data} onOpen={(studentId, attempt) => setReviewing({ student: studentId, attempt })} />}
        {data && view === 'marking' && reviewing && <Review key={reviewing.attempt} student={reviewing.student} attemptId={reviewing.attempt} aiAvailable={data.aiAvailable}
          onDone={() => { setReviewing(undefined); setNotice('Marked. Your student has been told.'); void load() }} onBack={() => setReviewing(undefined)} />}
        {data && view === 'send' && <SendExam data={data} onSent={count => { setNotice('Sent to ' + count + (count === 1 ? ' student.' : ' students.')); void load() }} onProblem={setProblem} />}
        {view === 'sent' && <section className="surface demo-panel"><h1>Sent exams</h1>
          {sent.length ? <div className="demo-table-scroll"><table className="demo-table"><thead><tr>{['Exam', 'Student', 'Sent', 'Due', 'Marking', 'Progress'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
            <tbody>{sent.map(item => <tr key={item.id}><td>{item.title}</td><td>{item.student}</td><td>{when(item.sentAt)}</td><td>{item.dueAt ?? '—'}</td>
              <td>{item.marking === 'teacher' ? 'By you' : 'AI when available'}</td><td>{item.started} started · {item.marked} marked</td></tr>)}</tbody></table></div>
            : <p>You have not sent anything yet.</p>}</section>}
        {!data && !problem && <p>Loading…</p>}
      </main>
    </div>
  </div>
}

function Students({ data, onOpen }: { data: Overview; onOpen: (id: string) => void }) {
  return <section className="surface demo-panel"><h1>My students</h1>
    <p>Everyone who shares a group with you. You can see all of their exams, practice, recordings and results.</p>
    {data.students.length ? <div className="demo-table-scroll"><table className="demo-table">
      <thead><tr>{['Student', 'Groups', 'Last sign-in', 'Waiting for you', 'Action'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
      <tbody>{data.students.map(item => <tr key={item.id}><td>{item.name}<br /><small>{item.email}</small></td><td>{item.groups.join(', ')}</td>
        <td>{item.lastLoginAt ? when(item.lastLoginAt) : 'Never'}</td><td>{item.pendingReviews || '—'}</td>
        <td><button type="button" className="btn btn-outline" onClick={() => onOpen(item.id)}>Open</button></td></tr>)}</tbody></table></div>
      : <p>You are not in a group with any student yet. Ask your academy administrator to add you to a group.</p>}</section>
}

function StudentView({ id, onBack, aiAvailable, onChanged, onProblem }: { id: string; onBack: () => void; aiAvailable: boolean; onChanged: () => void; onProblem: (text: string) => void }) {
  const [library, setLibrary] = useState<StudentRuns>()
  const [attemptId, setAttemptId] = useState('')
  useEffect(() => { api<StudentRuns>('teaching/' + id + '/runs').then(setLibrary).catch(error => onProblem(message(error))) }, [id, onProblem])
  if (attemptId) return <Review student={id} attemptId={attemptId} aiAvailable={aiAvailable} readOnly onBack={() => setAttemptId('')} onDone={onChanged} />
  return <section className="surface demo-panel">
    <button type="button" className="btn btn-outline" onClick={onBack}>← All students</button>
    <h1>{library?.student.name ?? 'Student'}</h1>
    {!library && <p>Loading…</p>}
    {library && !library.runs.length && <p>This student has not started anything yet.</p>}
    {library?.runs.map(run => <article className="demo-submission" key={run.id}>
      <strong>{run.scope.mode === 'exam' ? 'Full exam' : run.scope.paper ? PAPERS[run.scope.paper].label + (run.scope.part ? ' · Part ' + run.scope.part : '') : 'Practice'} #{run.materialNumber}</strong>
      <small>{when(run.createdAt)} · {run.source === 'demo' ? 'Demo' : 'AI'}{run.sent ? ' · sent by ' + run.sent.teacher + ' (“' + run.sent.title + '”)' : ''}</small>
      <div className="demo-actions">{run.attempts.length ? run.attempts.map(item => <button key={item.id} type="button" className="btn btn-outline" onClick={() => setAttemptId(item.id)}>
        {PAPERS[item.paper].short} · {item.state === 'graded' ? 'Results' : item.state === 'active' ? 'In progress' : 'Submitted'}</button>) : <small>Not started</small>}</div>
    </article>)}
  </section>
}

function Marking({ data, onOpen }: { data: Overview; onOpen: (student: string, attempt: string) => void }) {
  return <section className="surface demo-panel"><h1>To mark</h1>
    <p>Writing and Speaking your students sent to you, because AI is off for them or they asked you.</p>
    {data.reviews.length ? data.reviews.map(item => <article className="demo-notification" key={item.attemptId}>
      <span><strong>{item.student}</strong> · {item.paper === 'writing' ? 'Writing' : 'Speaking'}<br /><small>Sent {when(item.sentAt)}</small></span>
      <button type="button" className="btn btn-primary" onClick={() => onOpen(item.studentId, item.attemptId)}>Review and mark</button></article>)
      : <p>Nothing is waiting for you.</p>}</section>
}

/** The student's answers and recordings, with the two ways to mark them: by hand or with AI. */
function Review({ student, attemptId, aiAvailable, readOnly = false, onBack, onDone }: {
  student: string; attemptId: string; aiAvailable: boolean; readOnly?: boolean; onBack: () => void; onDone: () => void
}) {
  const [detail, setDetail] = useState<Detail>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => { api<Detail>('teaching/' + student + '/attempt/' + attemptId).then(setDetail).catch(error => setProblem(message(error))) }, [student, attemptId])
  if (!detail) return <section className="surface demo-panel"><button type="button" className="btn btn-outline" onClick={onBack}>← Back</button>{problem ? <p className="notice notice-error">{problem}</p> : <p>Loading…</p>}</section>

  const { attempt, awaitingMarks } = detail
  const report = attempt.report as Report | undefined
  const writing = attempt.paper === 'writing'
  const answers = Object.entries(attempt.answers).filter(([key, value]) => key.startsWith('writing-') && !key.endsWith('-selected') && value.trim())
  const turns = attempt.turns.length ? attempt.turns : report?.turns ?? []
  const limit = (part: number) => part === 0 ? 60 : 20

  async function mark(body: object) {
    setBusy(true); setProblem('')
    try { await api('teaching/' + student + '/mark/' + attemptId, 'POST', body); onDone() }
    catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }
  function manual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const parts = (report?.parts ?? []).filter(part => writing ? part.part > 0 : part.part === 0).map(part => ({
      part: part.part, points: form.get('points-' + part.part) === '' ? null : Number(form.get('points-' + part.part)),
      summary: String(form.get('summary-' + part.part) ?? ''), priority: String(form.get('priority-' + part.part) ?? '') || undefined,
      strengths: String(form.get('strengths-' + part.part) ?? '').split('\n').map(item => item.trim()).filter(Boolean),
    }))
    void mark({ mode: 'manual', parts })
  }

  return <section className="surface demo-panel">
    <button type="button" className="btn btn-outline" onClick={onBack}>← Back</button>
    <h1>{PAPERS[attempt.paper].label} #{attempt.examReference}</h1>
    {problem && <p className="notice notice-error" role="alert">{problem}</p>}
    {attempt.review?.state === 'reviewed' && <p className="notice">Marked{attempt.review.reviewer ? ' by ' + attempt.review.reviewer : ''}.</p>}
    {report && !report.sample && <ScoreStrip skills={report.skills} overall={report.overall} grade={report.grade} />}
    {writing && answers.map(([key, value]) => <div key={key}><h3>Student’s answer</h3><p className="demo-passage" lang="en">{value}</p></div>)}
    {!writing && turns.length > 0 && <div><h3>Recordings</h3>{turns.filter(turn => turn.role === 'candidate').map(turn => <div className="speech-row" key={turn.id}>
      <strong>Part {turn.part}</strong><p lang="en">{turn.text || 'No transcript (the student could not use AI).'}</p>
      {turn.media && <audio controls preload="metadata" aria-label={'Part ' + turn.part + ' recording'} src={forStudent(student, turn.media.url)} />}</div>)}</div>}
    {attempt.paper !== 'writing' && attempt.paper !== 'speaking' && report && <p>Reading and Listening are marked automatically. Open the student’s report to see each question.</p>}

    {awaitingMarks && !readOnly && report && <>
      <h2>Mark this work</h2>
      <div className="demo-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !aiAvailable} onClick={() => void mark({ mode: 'ai' })}><Sparkles size={16} /> Mark with AI</button>
        {!aiAvailable && <small>AI is not available for your account, so mark by hand.</small>}
        {aiAvailable && <small>Gets AI feedback on the answer or recordings. It counts towards your academy’s monthly AI allowance.</small>}
      </div>
      <form className="demo-form" onSubmit={manual}>
        <h3>Or mark by hand</h3>
        {report.parts.filter(part => writing ? part.part > 0 : part.part === 0).map(part => <fieldset key={part.part}>
          <legend>{part.part === 0 ? 'Speaking assessment' : 'Part ' + part.part + ' · ' + part.title}</legend>
          <label><span className="field-label">Marks (0–{limit(part.part)})<Req /></span><input name={'points-' + part.part} type="number" min={0} max={limit(part.part)} step={1} required /></label>
          <label><span className="field-label">Comment for the student<Req /></span><textarea name={'summary-' + part.part} required rows={3} maxLength={1500} /></label>
          <label>What went well (one per line)<textarea name={'strengths-' + part.part} rows={2} /></label>
          <label>What to improve<textarea name={'priority-' + part.part} rows={2} maxLength={800} /></label>
        </fieldset>)}
        <button type="submit" className="btn btn-primary" disabled={busy}>Send marks to the student</button>
      </form>
    </>}
  </section>
}

function SendExam({ data, onSent, onProblem }: { data: Overview; onSent: (count: number) => void; onProblem: (text: string) => void }) {
  const [library, setLibrary] = useState<ReturnType<typeof sharedLibrary>>()
  const [busy, setBusy] = useState(false)
  const [level, setLevel] = useState('')
  useEffect(() => { api<ReturnType<typeof sharedLibrary>>('teaching/library').then(setLibrary).catch(error => onProblem(message(error))) }, [onProblem])
  const ready = (library ?? []).filter(item => !level || item.level === level)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true); onProblem('')
    try {
      const result = await api<{ sent: number }>('teaching/send', 'POST', {
        runId: values.get('run'), studentIds: values.getAll('students').map(String), title: values.get('title'),
        dueAt: values.get('due') || null, marking: values.get('marking'),
      })
      form.reset(); onSent(result.sent)
    } catch (error) { onProblem(message(error)) }
    finally { setBusy(false) }
  }

  return <section className="surface demo-panel"><h1>Send an exam</h1>
    <p>Choose one of your exams or one a colleague in your academy already made, and the students who should receive it. Each student gets their own copy, so nothing they do changes the original, and nothing is generated again.</p>
    <label>Level<select value={level} onChange={event => setLevel(event.target.value)}>
      <option value="">All levels</option><option value="b1">B1 Preliminary</option><option value="b2">B2 First</option><option value="c1">C1 Advanced</option>
    </select></label>
    {!ready.length && library && <p>{level ? "No finished exams at this level yet." : "There are no finished exams in your academy yet. Generate one first under “My exams”."}</p>}
    {ready.length > 0 && <form className="demo-form" onSubmit={event => void submit(event)}>
      <label><span className="field-label">Exam<Req /></span><select name="run" required defaultValue="">
        <option value="" disabled>Choose an exam</option>
        {ready.map(item => <option key={item.id} value={item.id}>{levelLabel(item.level)} · {item.scope.mode === 'exam' ? 'Full exam' : item.scope.paper ? PAPERS[item.scope.paper].label + (item.scope.part ? ' · Part ' + item.scope.part : '') : 'Practice'} #{item.number} · {item.mine ? 'Mine' : item.author} · {when(item.createdAt)}</option>)}
      </select></label>
      <label><span className="field-label">Title shown to the student<Req /></span><input name="title" required maxLength={120} /></label>
      <div className="demo-two-columns">
        <label>Due date<input name="due" type="date" /></label>
        <label>Writing and Speaking<select name="marking" defaultValue="auto">
          <option value="auto">AI marks them when it is available</option>
          <option value="teacher">I will mark them myself</option>
        </select></label>
      </div>
      <fieldset><legend>Students<Req /></legend>{data.students.map(item => <label className="demo-check" key={item.id}>
        <input type="checkbox" name="students" value={item.id} />{item.name} <small>{item.groups.join(', ')}</small></label>)}</fieldset>
      <button type="submit" className="btn btn-primary" disabled={busy || !data.students.length}><Send size={16} /> Send</button>
    </form>}
  </section>
}
