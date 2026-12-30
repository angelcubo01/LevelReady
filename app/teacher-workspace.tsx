'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BookOpen, ClipboardCheck, Eye, GraduationCap, LayoutGrid, Send, Settings, Sparkles } from 'lucide-react'
import type { teacherOverview, sentList } from '../lib/multiacademy/teaching'
import { Dashboard, Drawer, useWorkspaceView } from './workspace-ui'
import { useStudentText } from './student-language'
import { PaperIcon } from './levelready'
import type { accessList, libraryList, libraryPage, previewLibrary } from '../lib/multiacademy/library-access'
import { levelLabel } from './level-label'
import { PAPER_IDS, hasSolutions, unitsFor, type Attempt, type Paper, type Run, type Report, type Scope } from '../lib/exam'
import { LEVEL_IDS, levelOf, type Level } from '../lib/levels'
import type { Identity } from '../lib/multiacademy/auth'
import ThemeSwitch from './theme-switch'
import AccountMenu from './account-menu'
import WorkspaceAccount from './workspace-account'
import { ScoreStrip } from './report'
import { Req } from './admin-ui'
import { api, message } from './client'

type Overview = ReturnType<typeof teacherOverview>
type Sent = ReturnType<typeof sentList>
type Item = Awaited<ReturnType<typeof libraryList>>[number]
type Access = ReturnType<typeof accessList>[number]
type StudentRuns = { student: { id: string; name: string }; runs: Run[] }
type Detail = { attempt: Attempt; awaitingMarks: boolean }
type View = 'home' | 'students' | 'marking' | 'library' | 'sent' | 'mine' | 'account'

const nav: { id: View; title: string; icon: typeof GraduationCap }[] = [
  { id: 'home', title: 'Home', icon: LayoutGrid },
  { id: 'students', title: 'My students', icon: GraduationCap },
  { id: 'library', title: 'Library', icon: BookOpen },
  { id: 'mine', title: 'My exams', icon: Sparkles },
  { id: 'sent', title: 'Assignments', icon: Eye },
  { id: 'marking', title: 'To mark', icon: ClipboardCheck },
  { id: 'account', title: 'My Account', icon: Settings },
]
/** The student owns their recordings, so a teacher plays them through the student. */
const forStudent = (student: string, url: string) => url.replace('/api/assets/', '/api/teaching/' + student + '/assets/')
const when = (value: string) => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export default function TeacherWorkspace({ user, academy }: { user: Identity; academy: string }) {
  const { t, locale } = useStudentText()
  const { view, navigate, menu, setMenu } = useWorkspaceView<View>(nav, 'home')
  const [data, setData] = useState<Overview>()
  const [sent, setSent] = useState<Sent>([])
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [student, setStudent] = useState('')
  const [reviewing, setReviewing] = useState<{ student: string; attempt: string }>()
  const [exam, setExam] = useState<string>()
  const [opened, setOpened] = useState<Access[]>([])

  const load = useCallback(async () => {
    try {
      const [overview, history, access] = await Promise.all([
        api<Overview>('teaching'), api<Sent>('teaching/sent'), api<Access[]>('teaching/access'),
      ])
      setData(overview)
      setSent(history)
      setOpened(access)
    } catch (error) { setProblem(message(error)) }
  }, [])
  /** "Send exam" on one of the teacher's own exams opens the same material from the library. */
  async function sendOwn(run: Run) {
    try {
      const item = await api<{ id: string }>('teaching/library/run/' + run.id)
      go('library')
      setExam(item.id)
    }
    catch (error) { setProblem(message(error)) }
  }
  useEffect(() => {
    if (view === 'account') return
    void load()
    const refresh = () => { void load() }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [load, view])
  const pending = data?.reviews.length ?? 0
  const go = (next: View) => { navigate(next); setProblem(''); setNotice(''); setStudent(''); setReviewing(undefined); setExam(undefined) }

  return <div className="shell">
    {menu && <button className="menu-shade" aria-label={t('Close')} onClick={() => setMenu(false)}/>}
    <aside className={'sidebar' + (menu ? ' sidebar-open' : '')}>
      <a className="brand" href="/"><img src="/levelready.svg" width={46} height={46} alt="" /><span>LevelReady</span></a>
      <nav aria-label={t("Teacher")}>{nav.map(({ id, title, icon: Icon }) =>
        <button key={id} type="button" className={'nav-link' + (view === id ? ' selected' : '')} aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
          <Icon size={18} />{t(title)}{id === 'marking' && pending > 0 && <span className="pill">{pending}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><p>{user.firstName} {user.lastName}</p><small>{t("Teacher ·")} {academy}</small></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle icon-button" aria-label={t("Toggle navigation")} aria-expanded={menu} onClick={() => setMenu(!menu)}><LayoutGrid size={21} /></button>
        <div className="breadcrumbs"><span>{academy}</span><strong>{t(nav.find(item => item.id === view)?.title ?? 'Home')}</strong></div>
        <ThemeSwitch />
        <AccountMenu email={user.email} name={user.firstName + ' ' + user.lastName} role={t('Teacher')} />
      </header>
      <main className="main demo-main">
        {problem && <p className="notice notice-error" role="alert">{t(problem)} <button className="text-button" onClick={() => { setProblem(''); void load() }}>{t('Retry')}</button></p>}
        {notice && <p className="notice" role="status">{t(notice)}</p>}
        {view === 'account' && <WorkspaceAccount studentLocale={locale} mode="account" email={user.email} workspaceName={academy} />}
        {data && view === 'home' && <Dashboard name={user.firstName} label={academy} cards={[
          { title: 'To mark', icon: ClipboardCheck, value: pending, detail: 'Review student work', action: () => go('marking') },
          { title: 'My students', icon: GraduationCap, value: data.students.length, detail: 'View groups and progress', action: () => go('students') },
          { title: 'Assignments', icon: Send, value: opened.filter(item => item.open).length, detail: 'Track active assignments', action: () => go('sent') },
          { title: 'Library', icon: BookOpen, detail: 'Find and assign material', action: () => go('library') },
          { title: 'My exams', icon: Sparkles, detail: 'Create or print an exam', action: () => go('mine') },
        ]}>
          {pending > 0 && <Marking data={data} onOpen={(student, attempt) => { go('marking'); setReviewing({ student, attempt }) }} />}
        </Dashboard>}
        {data && view === 'students' && !student && <Students data={data} onOpen={setStudent} onChanged={() => void load()} onProblem={setProblem} />}
        {data && view === 'students' && student && <StudentView key={student} id={student} onBack={() => setStudent('')} aiAvailable={data.aiAvailable}
          onChanged={() => void load()} onProblem={setProblem} />}
        {data && view === 'marking' && !reviewing && <Marking data={data} onOpen={(studentId, attempt) => setReviewing({ student: studentId, attempt })} />}
        {data && view === 'marking' && reviewing && <Review key={reviewing.attempt} student={reviewing.student} attemptId={reviewing.attempt} aiAvailable={data.aiAvailable}
          onDone={() => { setReviewing(undefined); setNotice('Marked. Your student has been told.'); void load() }} onBack={() => setReviewing(undefined)} />}
        {data && view === 'library' && <Library key={exam ?? 'all'} data={data} focus={exam} onCreate={() => go('mine')}
          onOpened={(text, refresh) => { setNotice(text); if (refresh) void load() }} onProblem={setProblem} />}
        {data && view === 'mine' && <MyExams level={user.level} aiAvailable={data.aiAvailable} onSend={run => void sendOwn(run)} onProblem={setProblem} />}
        {view === 'sent' && <Opened items={opened} sent={sent} onChange={setOpened} onProblem={setProblem} />}
        {!data && !problem && <p>{t("Loading…")}</p>}
      </main>
    </div>
  </div>
}

type Make = 'exam' | Paper

/** Creating and sending an exam in one place: choose what to create, wait for it, send it to students. */
function MyExams({ level: accountLevel, aiAvailable, onSend, onProblem }: { level: Level; aiAvailable: boolean; onSend: (run: Run) => void; onProblem: (text: string) => void }) {
  const { t } = useStudentText()
  const [runs, setRuns] = useState<Run[]>()
  const [level, setLevel] = useState<Level>(accountLevel)
  const [make, setMake] = useState<Make>('exam')
  const [part, setPart] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState('')
  const spec = levelOf(level)
  const paper = make === 'exam' ? undefined : spec.papers[make]
  const mine = runs?.filter(item => item.id === item.materialId && !item.sent)
  const waiting = Boolean(mine?.some(item => !item.units.some(unit => unit.state === 'error') && item.units.some(unit => unit.state !== 'ready')))

  const load = useCallback(async () => {
    try { setRuns(await api<Run[]>('runs')) } catch (error) { onProblem(message(error)) }
  }, [onProblem])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => { void load() }, 3000)
    return () => clearInterval(timer)
  }, [waiting, load])

  async function create() {
    const scope: Scope = make === 'exam' ? { mode: 'exam' } : part ? { mode: 'exercise', paper: make, part: Number(part) } : { mode: 'paper', paper: make }
    setBusy(true); onProblem('')
    try { await api('runs', 'POST', { scope, source: 'ai', level }); await load() }
    catch (error) { onProblem(message(error)) }
    finally { setBusy(false) }
  }
  async function act(task: () => Promise<unknown>) {
    onProblem('')
    try { await task() } catch (error) { onProblem(message(error)) }
    await load()
  }

  return <section className="surface demo-panel"><h1>{t("My exams")}</h1>
    <p>{t("Create an exam with AI, then send it to your students. It takes a few minutes to be ready.")}</p>
    <form className="demo-form exam-make" onSubmit={event => { event.preventDefault(); if (!busy) void create() }}>
      <h2>{t("Create exam")}</h2>
      <div className="demo-two-columns">
        <label>{t("Level")}<select aria-label={t("Exam level")} value={level} disabled={busy} onChange={event => { setLevel(event.target.value as Level); setPart('') }}>
          {LEVEL_IDS.map(id => <option key={id} value={id}>{levelLabel(id)}</option>)}</select></label>
        <label>{t("What to create")}<select aria-label={t("What to create")} value={make} disabled={busy} onChange={event => { setMake(event.target.value as Make); setPart('') }}>
          <option value="exam">{t("Full exam (all four papers)")}</option>
          {PAPER_IDS.map(id => <option key={id} value={id}>{t(spec.papers[id].label)}</option>)}</select></label>
        {paper && <label>{t("Which part")}<select aria-label={t("Which part")} value={part} disabled={busy} onChange={event => setPart(event.target.value)}>
          <option value="">{t("The whole paper")}</option>
          {paper.parts.map(item => <option key={item.part} value={item.part}>{t("Part")} {item.part} · {t(item.title)}</option>)}</select></label>}
      </div>
      <div className="demo-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || !aiAvailable}><Sparkles size={16} />{busy ? t("Creating…") : t("Create exam")}</button>
        {!aiAvailable && <small>{t("AI is not available for your account right now. Ask your platform administrator.")}</small>}
      </div>
    </form>
    <h2>{t("Saved material")}</h2>
    {!mine && <p>{t("Loading…")}</p>}
    {mine && !mine.length && <p>{t("You have not created any exams yet. Use the form above.")}</p>}
    {mine?.map(item => {
      const failed = item.units.filter(unit => unit.state === 'error')
      const ready = item.units.filter(unit => unit.state === 'ready').length
      const complete = item.units.length === unitsFor(item.scope, item.level).length && item.units.length > 0 && ready === item.units.length
      const answers = hasSolutions(item.units)
      return <article className="exam-row" key={item.id}>
        <div><strong>#{item.materialNumber} · {levelLabel(item.level)} · {scopeLabel(item.level, item.scope, t)}</strong><br />
          <small>{when(item.createdAt)} · {failed.length ? t("Something went wrong") : complete ? t("Ready") : t("Creating…") + ' ' + ready + ' ' + t("of") + ' ' + item.units.length + ' ' + t("parts ready")}</small></div>
        <div className="demo-actions">
          {failed.length > 0 && <button type="button" className="btn btn-outline" onClick={() => void act(async () => { for (const unit of failed) await api('runs/' + item.id + '/retry', 'POST', { paper: unit.paper, part: unit.part }) })}>{t("Try again")}</button>}
          {complete && item.source === 'ai' && <button type="button" className="btn btn-primary" onClick={() => onSend(item)}><Send size={16} /> {t("Assign")}</button>}
          {complete && <a className="btn btn-outline" href={'/api/print/' + item.id + '?mode=blank'} target="_blank" rel="noopener noreferrer">{t("Print")}</a>}
          {complete && answers && <a className="btn btn-outline" href={'/api/print/' + item.id + '?mode=solutions'} target="_blank" rel="noopener noreferrer">{t("Print with answers")}</a>}
          {item.scope.mode === 'exam' && (deleting === item.id
            ? <><button type="button" className="btn btn-danger" onClick={() => { setDeleting(''); void act(() => api('runs/' + item.id, 'DELETE')) }}>{t("Yes, delete")}</button>
              <button type="button" className="btn btn-outline" onClick={() => setDeleting('')}>{t("Keep")}</button></>
            : <button type="button" className="btn btn-outline" onClick={() => setDeleting(item.id)}>{t("Delete")}</button>)}
        </div>
      </article>
    })}
  </section>
}

function GroupPicker({ groups, value, onChange, disabled }: { groups: Overview['groups']; value: string; onChange: (groupId: string) => void; disabled?: boolean }) {
  const { t } = useStudentText()
  return <label>{t("Group")}<select aria-label={t("Group")} value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
    <option value="">{t("All my groups")}</option>
    {groups.map(group => <option key={group.id} value={group.id}>{[group.name, group.level].filter(Boolean).join(' · ')}</option>)}
  </select></label>
}

function Students({ data, onOpen, onChanged, onProblem }: { data: Overview; onOpen: (id: string) => void; onChanged: () => void; onProblem: (text: string) => void }) {
  const [groupId, setGroupId] = useState('')
  const [busy, setBusy] = useState(false)
  const { t } = useStudentText()
  const [query, setQuery] = useState('')
  const students = data.students.filter(item => (!groupId || item.groupIds.includes(groupId)) &&
    (item.name + ' ' + item.email).toLowerCase().includes(query.trim().toLowerCase()))
  async function generation(id: string, allowed: boolean) {
    setBusy(true); onProblem('')
    try { await api('teaching/groups/' + id + '/generation', 'POST', { allowed }); onChanged() }
    catch (error) { onProblem(message(error)) }
    finally { setBusy(false) }
  }
  return <section className="surface demo-panel"><h1>{t("My students")}</h1>
    <div className="demo-form"><input type="search" aria-label={t('Search by name or email')} placeholder={t('Search by name or email')} value={query} onChange={event => setQuery(event.target.value)} /></div>
    {data.groups.length > 0 && <div className="demo-actions demo-form"><GroupPicker groups={data.groups} value={groupId} onChange={setGroupId} /></div>}
    {data.groups.length > 0 && <details><summary>{t("Group settings")}</summary><fieldset className="demo-form" disabled={busy}><legend>{t("Students can create new AI material")}</legend>
      <p><small>{t("When this is off, students in the group can still use the demo and the material you open for them.")}</small></p>
      {data.groups.filter(group => !groupId || group.id === groupId).map(group => <label className="demo-check" key={group.id}>
        <input type="checkbox" checked={group.studentGeneration} onChange={event => void generation(group.id, event.target.checked)} />
        <span>{[group.name, group.level].filter(Boolean).join(' · ')}</span></label>)}
    </fieldset></details>}
    {students.length ? <div className="demo-table-scroll"><table className="demo-table">
      <thead><tr>{['Student', 'Level', 'Groups', 'Last sign-in', 'Waiting for you', 'Action'].map(title => <th scope="col" key={title}>{t(title)}</th>)}</tr></thead>
      <tbody>{students.map(item => <tr key={item.id}><td data-label={t("Student")}>{item.name}<br /><small>{item.email}</small></td><td data-label={t("Level")}>{levelLabel(item.level)}</td><td data-label={t("Groups")}>{item.groups.join(', ')}</td>
        <td data-label={t("Last sign-in")}>{item.lastLoginAt ? when(item.lastLoginAt) : t("Never")}</td><td data-label={t("Waiting for you")}>{item.pendingReviews || '—'}</td>
        <td data-label={t("Action")}><button type="button" className="btn btn-outline" onClick={() => onOpen(item.id)}>{t("Open")}</button></td></tr>)}</tbody></table></div>
      : <p>{query ? t('No one matches this search.') : groupId ? t("This group has no active students.") : t("Ask your academy administrator to add you to a group with students.")}</p>}</section>
}

function StudentView({ id, onBack, aiAvailable, onChanged, onProblem }: { id: string; onBack: () => void; aiAvailable: boolean; onChanged: () => void; onProblem: (text: string) => void }) {
  const { t } = useStudentText()
  const [library, setLibrary] = useState<StudentRuns>()
  const [attemptId, setAttemptId] = useState('')
  useEffect(() => { api<StudentRuns>('teaching/' + id + '/runs').then(setLibrary).catch(error => onProblem(message(error))) }, [id, onProblem])
  if (attemptId) return <Review student={id} attemptId={attemptId} aiAvailable={aiAvailable} readOnly onBack={() => setAttemptId('')} onDone={onChanged} />
  return <section className="surface demo-panel">
    <button type="button" className="btn btn-outline" onClick={onBack}>{t("← All students")}</button>
    <h1>{library?.student.name ?? t("Student")}</h1>
    {!library && <p>{t("Loading…")}</p>}
    {library && !library.runs.length && <p>{t("This student has not started anything yet.")}</p>}
    {library?.runs.map(run => <article className="demo-submission" key={run.id}>
      <strong>{levelLabel(run.level)} · {run.scope.mode === 'exam' ? t("Full exam") : run.scope.paper ? t(levelOf(run.level).papers[run.scope.paper].label) + (run.scope.part ? ' ' + t("· Part") + ' ' + run.scope.part : '') : t("Practice")} #{run.materialNumber}</strong>
      <small>{when(run.createdAt)} · {run.source === 'demo' ? t("Demo") : t("AI")}{run.sent ? ' ' + t("· sent by") + ' ' + run.sent.teacher + ' (“' + run.sent.title + '”)' : ''}</small>
      <div className="demo-actions">{run.attempts.length ? run.attempts.map(item => <button key={item.id} type="button" className="btn btn-outline" onClick={() => setAttemptId(item.id)}>
        {t(levelOf(run.level).papers[item.paper].short)} · {item.state === 'graded' ? t("Results") : item.state === 'active' ? t("In progress") : t("Submitted")}</button>) : <small>{t("Not started")}</small>}</div>
    </article>)}
  </section>
}

function Marking({ data, onOpen }: { data: Overview; onOpen: (student: string, attempt: string) => void }) {
  const { t } = useStudentText()
  return <section className="surface demo-panel"><h1>{t("To mark")}</h1>
    <p>{t("Writing and Speaking your students sent to you, because AI is off for them or they asked you.")}</p>
    {data.reviews.length ? data.reviews.map(item => <article className="demo-notification" key={item.attemptId}>
      <span><strong>{item.student}</strong> · {item.paper === 'writing' ? t("Writing") : t("Speaking")}<br /><small>{t("Sent")} {when(item.sentAt)}</small></span>
      <button type="button" className="btn btn-primary" onClick={() => onOpen(item.studentId, item.attemptId)}>{t("Review and mark")}</button></article>)
      : <p>{t("Nothing is waiting for you.")}</p>}</section>
}

/** The student's answers and recordings, with the two ways to mark them: by hand or with AI. */
function Review({ student, attemptId, aiAvailable, readOnly = false, onBack, onDone }: {
  student: string; attemptId: string; aiAvailable: boolean; readOnly?: boolean; onBack: () => void; onDone: () => void
}) {
  const { t } = useStudentText()
  const [detail, setDetail] = useState<Detail>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => { api<Detail>('teaching/' + student + '/attempt/' + attemptId).then(setDetail).catch(error => setProblem(message(error))) }, [student, attemptId])
  if (!detail) return <section className="surface demo-panel"><button type="button" className="btn btn-outline" onClick={onBack}>{t("← Back")}</button>{problem ? <p className="notice notice-error">{t(problem)}</p> : <p>{t("Loading…")}</p>}</section>

  const { attempt, awaitingMarks } = detail
  const report = attempt.report as Report | undefined
  const writing = attempt.paper === 'writing'
  const answers = Object.entries(attempt.answers).filter(([key, value]) => key.startsWith('writing-') && !key.endsWith('-selected') && value.trim())
  const turns = attempt.turns.length ? attempt.turns : report?.turns ?? []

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
    <button type="button" className="btn btn-outline" onClick={onBack}>{t("← Back")}</button>
    <h1>{t(levelOf(attempt.level).papers[attempt.paper].label)} #{attempt.examReference}</h1>
    {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
    {attempt.review?.state === 'reviewed' && <p className="notice">{t("Marked")}{attempt.review.reviewer ? ' ' + t("by") + ' ' + attempt.review.reviewer : ''}.</p>}
    {report && !report.sample && <ScoreStrip skills={report.skills} overall={report.overall} grade={report.grade} level={attempt.level} />}
    <div className="review-grid"><div className="review-work">
    {writing && answers.map(([key, value]) => <div key={key}><h3>{t("Student’s answer")}</h3><p className="demo-passage" lang="en">{value}</p></div>)}
    {!writing && turns.length > 0 && <div><h3>{t("Recordings")}</h3>{turns.filter(turn => turn.role === 'candidate').map(turn => <div className="speech-row" key={turn.id}>
      <strong>{t("Part")} {turn.part}</strong><p lang="en">{turn.text || 'No transcript (the student could not use AI).'}</p>
      {turn.media && <audio controls preload="metadata" aria-label={t("Part") + ' ' + turn.part + ' ' + t("recording")} src={forStudent(student, turn.media.url)} />}</div>)}</div>}
    {attempt.paper !== 'writing' && attempt.paper !== 'speaking' && report && <p>{t("Reading and Listening are marked automatically. Open the student’s report to see each question.")}</p>}

    </div>
    {awaitingMarks && !readOnly && report && <div className="demo-form">
      <h2>{t("Mark this work")}</h2>
      <div className="demo-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !aiAvailable} onClick={() => void mark({ mode: 'ai' })}><Sparkles size={16} /> {t("Mark with AI")}</button>
        {!aiAvailable && <small>{t("AI is not available for your account, so mark by hand.")}</small>}
        {aiAvailable && <small>{t("Gets AI feedback on the answer or recordings. It counts towards your academy’s monthly AI allowance.")}</small>}
      </div>
      <form className="demo-form" onSubmit={manual}>
        <h3>{t("Or mark by hand")}</h3>
        {report.parts.filter(part => writing ? part.part > 0 : part.part === 0).map(part => <fieldset key={part.part}>
          <legend>{part.part === 0 ? t("Speaking assessment") : t("Part") + ' ' + part.part + ' · ' + part.title}</legend>
          <label><span className="field-label">{t("Marks (0–")}{part.max})<Req /></span><input name={'points-' + part.part} type="number" min={0} max={part.max} step={1} required /></label>
          <label><span className="field-label">{t("Comment for the student")}<Req /></span><textarea name={'summary-' + part.part} required rows={3} maxLength={1500} /></label>
          <label>{t("What went well (one per line)")}<textarea name={'strengths-' + part.part} rows={2} /></label>
          <label>{t("What to improve")}<textarea name={'priority-' + part.part} rows={2} maxLength={800} /></label>
        </fieldset>)}
        <button type="submit" className="btn btn-primary" disabled={busy}>{t("Send marks to the student")}</button>
      </form>
    </div>}
    </div>
  </section>
}

type Kind = 'exam' | 'paper' | 'exercise'
const kinds: { id: Kind; title: string }[] = [{ id: 'exam', title: 'Full exams' }, { id: 'paper', title: 'Whole papers' }, { id: 'exercise', title: 'Single parts' }]

function scopeLabel(level: Level, scope: Scope, t: ReturnType<typeof useStudentText>['t'] ) {
  if (scope.mode === 'exam') return t('Full exam')
  const paper = scope.paper ? levelOf(level).papers[scope.paper] : undefined
  if (!paper) return t('Practice')
  return t(paper.label) + ' · ' + (scope.part ? t('Part {n}', { n: scope.part }) + ' · ' + t(paper.parts[scope.part - 1]?.title ?? '') : t('Whole paper'))
}

/** Everything that can be opened from an item: the whole of it, any of its papers, or any of its parts. */
function choices(item: Item, t: ReturnType<typeof useStudentText>['t']) {
  const result: { key: string; scope: Scope; label: string }[] = [{ key: 'all', scope: item.scope, label: t('All of it') + ' · ' + scopeLabel(item.level, item.scope, t) }]
  if (item.scope.mode === 'exercise') return result
  const papers = PAPER_IDS.filter(paper => item.parts.some(part => part.paper === paper))
  for (const paper of item.scope.mode === 'exam' ? papers : []) result.push({ key: paper, scope: { mode: 'paper', paper }, label: scopeLabel(item.level, { mode: 'paper', paper }, t) })
  for (const { paper, part } of item.parts) result.push({ key: paper + part, scope: { mode: 'exercise', paper, part }, label: scopeLabel(item.level, { mode: 'exercise', paper, part }, t) })
  return result
}

/** The platform-wide library: every finished AI exam and exercise from every academy, without any authorship. */
function Library({ data, focus, onCreate, onOpened, onProblem }: {
  data: Overview; focus?: string; onCreate: () => void; onOpened: (text: string, refresh: boolean) => void; onProblem: (text: string) => void
}) {
  const { t, intlLocale } = useStudentText()
  const [results, setResults] = useState<Awaited<ReturnType<typeof libraryPage>>>()
  const [filters, setFilters] = useState(() => {
    const params = new URLSearchParams(location.search)
    return { level: params.get('level') || '', kind: params.get('kind') || '', paper: params.get('paper') || '',
      part: params.get('part') || '', q: params.get('q') || '', sort: params.get('sort') || 'recent', page: Number(params.get('page')) || 1 }
  })
  const { level, kind, paper, part, q, sort } = filters
  const [selected, setSelected] = useState<Item>()
  const [preview, setPreview] = useState<Item>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [refresh, setRefresh] = useState(0)
  function change(values: Partial<typeof filters>) {
    setFilters(current => ({ ...current, page: 1, ...values }))
  }
  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, String(value))
    history.replaceState(null, '', '?view=library&' + query)
    setProblem('')
    const handle = setTimeout(() => {
      api<Awaited<ReturnType<typeof libraryPage>>>('teaching/library?' + query, 'GET', undefined, controller.signal)
        .then(data => { if (!controller.signal.aborted) setResults(data) })
        .catch(error => { if (!controller.signal.aborted) setProblem(message(error)) })
    }, 180)
    return () => { controller.abort(); clearTimeout(handle) }
  }, [filters, refresh])
  useEffect(() => {
    if (!focus) return
    let active = true
    api<Item[]>('teaching/library?item=' + encodeURIComponent(focus)).then(items => {
      if (!active) return
      if (items[0]) setSelected(items[0])
      else onProblem('This exam is not in the library yet.')
    }).catch(error => { if (active) onProblem(message(error)) })
    return () => { active = false }
  }, [focus, onProblem])
  const maxPart = PAPER_IDS.some(id => id === paper) ? Math.max(0, ...LEVEL_IDS.filter(id => !level || id === level)
    .map(id => levelOf(id).papers[paper as Paper].parts.length)) : 0
  async function copy(entry: Item) {
    setBusy(true); onProblem('')
    try { await api('teaching/library/' + entry.id + '/copy', 'POST', entry.scope); onOpened('Added to My exams.', false) }
    catch (error) { onProblem(message(error)) }
    finally { setBusy(false) }
  }
  function paginate(page: number) {
    change({ page })
    window.scrollTo({ top: 0 })
  }
  return <section className="catalog">
    <header className="catalog-header"><h1>{t('Library')}</h1>
      <button className="btn btn-primary" onClick={onCreate}><Sparkles size={16}/>{t('Create exam')}</button></header>
    <div className="demo-form surface catalog-tools">
      <input type="search" maxLength={120} value={q} placeholder={t('Search by reference, title or instructions')}
        aria-label={t('Search library')} onChange={event => change({ q: event.target.value })}/>
      <div className="catalog-filters">
        <label>{t('Exam level')}<select value={level} onChange={event => change({ level: event.target.value, part: '' })}>
          <option value="">{t('All levels')}</option>{LEVEL_IDS.map(id => <option key={id} value={id}>{levelLabel(id)}</option>)}</select></label>
        <label>{t('Type')}<select value={kind} onChange={event => change({ kind: event.target.value })}>
          <option value="">{t('All types')}</option>{kinds.map(entry => <option key={entry.id} value={entry.id}>{t(entry.title)}</option>)}</select></label>
        <label>{t('Paper')}<select value={paper} onChange={event => change({ paper: event.target.value, part: '' })}>
          <option value="">{t('All papers')}</option>{PAPER_IDS.map(id => <option key={id} value={id}>{t(levelOf((level || 'b2') as Level).papers[id].short)}</option>)}</select></label>
        <label>{t('Part')}<select value={part} disabled={!maxPart} onChange={event => change({ part: event.target.value })}>
          <option value="">{t('All parts')}</option>{Array.from({ length: maxPart }, (_, index) => <option key={index} value={index + 1}>{t('Part {n}', { n: index + 1 })}</option>)}</select></label>
        <label>{t('Sort by')}<select value={sort} onChange={event => change({ sort: event.target.value })}>
          <option value="recent">{t('Newest first')}</option><option value="oldest">{t('Oldest first')}</option><option value="number">{t('Reference')}</option>
        </select></label>
      </div>
    </div>
    <div className="catalog-header"><strong role="status">{results ? t('{n} results', { n: results.total }) : t('Loading…')}</strong>
      <button className="text-button" onClick={() => change({ level: '', kind: '', paper: '', part: '', q: '', sort: 'recent' })}>{t('Clear filters')}</button></div>
    {problem && <p className="notice notice-error" role="alert">{t(problem)} <button className="text-button" onClick={() => setRefresh(refresh + 1)}>{t('Retry')}</button></p>}
    {results?.total === 0 && <p className="surface empty">{t('Nothing matches these filters yet.')}</p>}
    <div className="catalog-grid">{results?.items.map(entry => {
      const papers = levelOf(entry.level).papers
      const minutes = entry.scope.mode === 'exam' ? PAPER_IDS.reduce((sum, id) => sum + papers[id].minutes, 0)
        : entry.scope.part ? papers[entry.scope.paper!].parts[entry.scope.part - 1].minutes : papers[entry.scope.paper!].minutes
      return <article className="surface material" key={entry.id}>
        <div className="catalog-header"><span className={'paper-icon ' + (entry.scope.paper || 'reading')}>
          {entry.scope.paper ? <PaperIcon paper={entry.scope.paper} /> : <BookOpen size={22}/>}</span>
          <strong>{levelLabel(entry.level)} · #{entry.number}</strong></div>
        <h2>{scopeLabel(entry.level, entry.scope, t)}</h2>
        <p>{t(entry.title)}</p>
        <small>{minutes} min · {t(entry.parts.length === 1 ? '{n} part' : '{n} parts', { n: entry.parts.length })} · {new Date(entry.createdAt).toLocaleDateString(intlLocale)}</small>
        {entry.openByMe > 0 && <span className="assigned-count">{t('Active assignments')} · {entry.openByMe}</span>}
        <div className="inline-actions"><button className="btn btn-primary" onClick={() => setSelected(entry)}><Send size={15}/>{t('Assign')}</button>
          <button className="btn btn-outline" onClick={() => setPreview(entry)}>{t('Preview')}</button></div>
        <button className="text-button" disabled={busy} onClick={() => void copy(entry)}>{t('Add to My exams')}</button>
      </article>
    })}</div>
    {results && results.pages > 1 && <div className="pagination">
      <button className="btn btn-outline" disabled={results.page === 1} onClick={() => paginate(results.page - 1)}>{t('Previous')}</button>
      {results.page} / {results.pages}
      <button className="btn btn-outline" disabled={results.page === results.pages} onClick={() => paginate(results.page + 1)}>{t('Next')}</button>
    </div>}
    {preview && <Preview item={preview} onClose={() => setPreview(undefined)} onAssign={() => { setSelected(preview); setPreview(undefined) }}/>}
    {selected && <OpenForm key={selected.id} item={selected} data={data} onClose={() => setSelected(undefined)}
      onOpened={(count, emailFailed) => {
        setSelected(undefined)
        setRefresh(value => value + 1)
        onOpened(t('Assigned to {n} students.', { n: count }) + (emailFailed ? ' ' + t('Email could not be sent to {n} students.', { n: emailFailed }) : ''), true)
      }} />}
  </section>
}

function Preview({ item, onClose, onAssign }: { item: Item; onClose: () => void; onAssign: () => void }) {
  const { t } = useStudentText()
  const [units, setUnits] = useState<ReturnType<typeof previewLibrary>>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<ReturnType<typeof previewLibrary>>('teaching/library/' + item.id + '/preview').then(setUnits).catch(error => setError(message(error)))
  }, [item.id])
  return <Drawer title={t('Preview') + ' · #' + item.number} onClose={onClose}>
    <button className="btn btn-primary" onClick={onAssign}>{t('Assign')}</button>
    {error && <p role="alert">{t(error)}</p>}
    {!units && !error && <p>{t('Loading…')}</p>}
    {units?.map(unit => <article className="preview-unit" key={unit.paper + unit.part}>
      <strong>{t(levelOf(item.level).papers[unit.paper].short)} · {unit.part} · {t(unit.title)}</strong>
      <p lang="en">{unit.excerpt}</p>
    </article>)}
  </Drawer>
}

function OpenForm({ item, data, onClose, onOpened }: {
  item: Item; data: Overview; onClose: () => void; onOpened: (count: number, emailFailed: number) => void
}) {
  const { t } = useStudentText()
  const [problem, onProblem] = useState('')
  const [step, setStep] = useState(0)
  const steps = ['Material', 'Recipients', 'Confirm assignment']
  const options = choices(item, t)
  const [picked, setPicked] = useState<string[]>(['all'])
  const wholeItem = picked.includes('all')
  const scopes = options.filter(entry => wholeItem ? entry.key === 'all' : picked.includes(entry.key)).map(entry => entry.scope)
  const toggle = (key: string, checked: boolean) => setPicked(keys => key === 'all' ? (checked ? ['all'] : []) : checked ? [...keys.filter(k => k !== 'all'), key] : keys.filter(k => k !== key))
  const [groupId, setGroupId] = useState(() => data.groups.find(group =>
    data.students.some(student => student.level === item.level && student.groupIds.includes(group.id)))?.id ?? data.groups[0]?.id ?? '')
  const [everyone, setEveryone] = useState(true)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const students = data.students.filter(student => (!groupId || student.groupIds.includes(groupId)) && student.level === item.level)
  const chosen = students.filter(student => selected.includes(student.id)).map(student => student.id)
  const whole = everyone && Boolean(groupId)
  const ready = (whole || chosen.length > 0) && scopes.length > 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !ready || step !== 2) return
    const values = new FormData(event.currentTarget)
    setBusy(true); onProblem('')
    try {
      const result = await api<{ students: number; emailFailed: number }>('teaching/library/open', 'POST', {
        libraryId: item.id, scopes,
        groupId: groupId || undefined, studentIds: whole ? undefined : chosen,
        title: values.get('title'), dueAt: values.get('due') || null, marking: values.get('marking'), notify: values.get('notify') === 'on',
      })
      onOpened(result.students, result.emailFailed)
    } catch (error) { onProblem(message(error)) }
    finally { setBusy(false) }
  }

  return <Drawer title={t('Assign') + ' · #' + item.number} busy={busy} onClose={onClose}>
    <div className="steps">{steps.map((label, index) => <span key={label} aria-current={index === step ? 'step' : undefined}>
      {index + 1} · {t(label)}</span>)}</div>
    {problem && <p role="alert" className="notice notice-error">{t(problem)}</p>}
    <form className="demo-form" onSubmit={event => void submit(event)}>
      {step === 0 && <fieldset className="exam-recipients"><legend>{t('Select material')}</legend>
        {options.map(entry => <label className="demo-check" key={entry.key}>
          <input type="checkbox" checked={picked.includes(entry.key)} onChange={event => toggle(entry.key, event.target.checked)} />
          <span>{entry.label}</span></label>)}
      </fieldset>}
      <div hidden={step !== 2}><div className="demo-form">
        <div className="notice">{scopes.length} · {t('Material')} · {students.filter(student => whole || chosen.includes(student.id)).length} {t('Students')}
          {groupId && ' · ' + data.groups.find(group => group.id === groupId)?.name}</div>
        <ul>{options.filter(entry => picked.includes(entry.key)).map(entry => <li key={entry.key}>{entry.label}</li>)}</ul>
    <label><span className="field-label">{t("Title shown to the student")}<Req /></span><input name="title" required maxLength={120} disabled={busy || step !== 2} defaultValue={levelLabel(item.level) + ' #' + item.number} /></label>
    <div className="demo-two-columns">
      <label>{t("Due date")}<input name="due" type="date" readOnly={busy} /></label>
      <label>{t("Writing and Speaking")}<select name="marking" defaultValue="auto" disabled={busy}>
        <option value="auto">{t("AI marks them when it is available")}</option>
        <option value="teacher">{t("I will mark them myself")}</option>
      </select></label>
    </div>
      </div></div>
    {step === 1 && <>
    <GroupPicker groups={data.groups} value={groupId} disabled={busy} onChange={id => { setGroupId(id); setSelected([]); if (!id) setEveryone(false) }} />
    {groupId && <label className="demo-check"><input type="checkbox" checked={everyone} disabled={busy} onChange={event => setEveryone(event.target.checked)} />
      <span>{t("Everyone in this group at")} {levelLabel(item.level)}{t(", including students who join later")}</span></label>}
    {!whole && <fieldset disabled={busy} className="exam-recipients"><legend>{t("Students (")}{chosen.length} {t("selected)")}</legend>
      {students.length ? students.map(student => <label className="demo-check" key={student.id}>
        <input type="checkbox" checked={selected.includes(student.id)}
          onChange={event => { const checked = event.target.checked; setSelected(ids => checked ? [...ids, student.id] : ids.filter(id => id !== student.id)) }} />
        <span>{student.name} <small>{student.email} · {levelLabel(student.level)}</small>{!groupId && <small>{student.groups.join(', ')}</small>}</span>
      </label>) : <p>{t("No students at")} {levelLabel(item.level)} {t("in")} {groupId ? t("this group") : t("your active groups")}.</p>}
    </fieldset>}
    {whole && <p>{t('{n} eligible students', { n: students.length })}</p>}
    </>}
    <div hidden={step !== 2}><label className="demo-check"><input type="checkbox" name="notify" defaultChecked disabled={busy} /><span>{t("Send the students a notification and email")}</span></label></div>
    <div className="demo-actions">
      {step > 0 && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setStep(step - 1)}>{t('Back')}</button>}
      {step < 2 ? <button key="next" type="button" className="btn btn-primary" disabled={step === 0 ? !scopes.length : !ready}
        onClick={() => setStep(step + 1)}>{t('Next')}</button> :
        <button key="submit" type="submit" className="btn btn-primary" disabled={busy || !ready}><Eye size={16} />{t(busy ? 'Assigning…' : 'Confirm assignment')}</button>}
    </div>
  </form>
  </Drawer>
}

/** What the teacher opened, which they can close or open again, and the exams sent before the library existed. */
function Opened({ items, sent, onChange, onProblem }: { items: Access[]; sent: Sent; onChange: (items: Access[]) => void; onProblem: (text: string) => void }) {
  const { t } = useStudentText()
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState('')
  const selected = items.find(item => item.id === detail)
  async function toggle(item: Access) {
    setBusy(true); onProblem('')
    try { onChange(await api<Access[]>('teaching/access/' + item.id, 'POST', { open: !item.open })) }
    catch (error) { onProblem(message(error)) }
    finally { setBusy(false) }
  }
  return <section className="surface demo-panel"><h1>{t("Assignments")}</h1>
    {selected && <Drawer title={selected.title} onClose={() => setDetail('')}>
      <h3>{t('Progress')}</h3>
      {selected.progress.map(person => <div key={person.id} className="catalog-header preview-unit">
        <strong>{person.name}</strong><span className="pill">{t(person.state)}</span>
      </div>)}
      {!selected.progress.length && <p>{t('This group has no active students.')}</p>}
    </Drawer>}
    {items.length ? <div className="demo-table-scroll"><table className="demo-table">
      <thead><tr>{['Title', 'Material', 'Who', 'Due', 'Marking', 'Progress', 'Status'].map(title => <th scope="col" key={title}>{t(title)}</th>)}</tr></thead>
      <tbody>{items.map(item => <tr key={item.id}><td data-label={t("Title")}>{item.title}<br /><small>{when(item.openedAt)}</small></td>
        <td data-label={t("Material")}>#{item.number} · {levelLabel(item.level)}<br /><small>{scopeLabel(item.level, item.scope, t)}</small></td>
        <td data-label={t("Who")}>{item.audience === 'group' ? (item.group ?? t("Deleted group")) : item.students.join(', ')}</td><td data-label={t("Due")}>{item.dueAt ?? '—'}</td>
        <td data-label={t("Marking")}>{item.marking === 'teacher' ? t("By you") : t("AI when available")}</td>
        <td data-label={t("Progress")}><button className="text-button" onClick={() => setDetail(item.id)}>{item.started}/{item.eligible} {t("started ·")} {item.marked} {t("marked")}</button></td>
        <td data-label={t("Status")}><button type="button" className={'btn ' + (item.open ? 'btn-outline' : 'btn-primary')} disabled={busy} onClick={() => void toggle(item)}>
          {item.open ? t("Close") : t("Open again")}</button><br /><small>{item.open ? t("Visible to students") : t("Closed")}</small></td></tr>)}</tbody></table></div>
      : <p>{t("Nothing is open to your students. Open material from the Library.")}</p>}
    {sent.length > 0 && <><h2>{t("Sent before")}</h2><div className="demo-table-scroll"><table className="demo-table"><thead><tr>{['Exam', 'Student', 'Sent', 'Due', 'Marking', 'Progress'].map(title => <th scope="col" key={title}>{t(title)}</th>)}</tr></thead>
      <tbody>{sent.map(item => <tr key={item.id}><td data-label={t("Exam")}>{item.title}</td><td data-label={t("Student")}>{item.student}</td><td data-label={t("Sent")}>{when(item.sentAt)}</td><td data-label={t("Due")}>{item.dueAt ?? '—'}</td>
        <td data-label={t("Marking")}>{item.marking === 'teacher' ? t("By you") : t("AI when available")}</td><td data-label={t("Progress")}>{item.started} {t("started ·")} {item.marked} {t("marked")}</td></tr>)}</tbody></table></div></>}
  </section>
}
