'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowLeftRight, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, FileText, Headphones, History, LayoutGrid, LoaderCircle, Mic, Play, Printer, RotateCcw, Send, Settings, Sparkles, Target, Trash2 } from 'lucide-react'
import { PAPER_IDS, eur, formatTime, hasSolutions, unitsFor, type Attempt, type Paper, type Run, type Scope, type Score, type Source, type Usage } from '../lib/exam'
import { DEFAULT_LEVEL, LEVEL_IDS, levelOf, partCount, type Level } from '../lib/levels'
import { Filters } from './workspace-ui'
import { api, message } from './client'
import { localModel } from '../lib/catalogue'
import ThemeSwitch from './theme-switch'
import AccountMenu from './account-menu'
import Transfer from './transfer'
import { levelLabel } from './level-label'
import { features } from '../lib/features'
import ModelSettings from './model-settings'
import AttemptView from './attempt'
import ReportView, { ScoreStrip } from './report'
import WorkspaceAccount from './workspace-account'
import NotificationBell from './notification-bell'
import type { StudentLocale } from '../lib/student-locale'
import { useStudentText } from './student-language'

type Page = 'tasks' | 'progress' | 'home' | 'history' | 'practice' | 'settings' | 'transfer' | 'run' | 'attempt'
type Location = { view: Page; id?: string }
type Assigned = { id: string; title: string; teacher: string; dueAt: string | null; level: Level; scope: Scope; openedAt: string }
type Status = { ai: boolean; canSendToTeacher?: boolean; partsOnly?: boolean; canGenerate?: boolean; level?: Level; savedKey?: boolean; usage?: Usage; pricesAsOf?: string; models?: Record<string, string> }
type RunView = { run: Run; skills: Score[]; overall: number | null; grade: string | null }
type Trend = { latest: Score; previous: Score | null }
const icons = { reading: BookOpen, writing: FileText, listening: Headphones, speaking: Mic }
const studioNavigation = [
  { id: 'home', title: 'Home', Icon: LayoutGrid },
  { id: 'history', title: 'Full exams', Icon: ClipboardCheck },
  { id: 'practice', title: 'Practice by part', Icon: Target },
  { id: 'transfer', title: 'Transfer', Icon: ArrowLeftRight },
  { id: 'settings', title: 'Settings', Icon: Settings },
] as const
// A hidden feature disappears from the menu, and a typed or bookmarked address for it opens Home.
const pages: Page[] = (['tasks', 'progress', 'home', 'history', 'practice', 'settings', 'transfer', 'run', 'attempt'] as Page[]).filter(page => page !== 'transfer' || features.transfer)

function fromLocation(): Location {
  const query = new URLSearchParams(location.search)
  const view = query.get('view') as Page | null
  return { view: view && pages.includes(view) ? view : 'home', id: query.get('id') ?? undefined }
}
function date(value: string, locale: string) { return new Date(value).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) }
export function PaperIcon({ paper, size = 22 }: { paper: Paper; size?: number }) { const Icon = icons[paper]; return <Icon size={size} strokeWidth={1.8} /> }
export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) { return <div className={'notice ' + (error ? 'notice-error' : '')} role={error ? 'alert' : 'status'}>{children}</div> }
export function Spin() { return <LoaderCircle size={17} className="spin" /> }

export default function B2Ready({ personalEmail, workspaceName, displayName, accountLevel = DEFAULT_LEVEL, studentLocale, teacher = false, onSendExam }: {
  personalEmail?: string; workspaceName?: string; displayName?: string; accountLevel?: Level; studentLocale?: StudentLocale; teacher?: boolean; onSendExam?: (run: Run) => void
}) {
  const { t } = useStudentText()
  const available = studioNavigation.filter(item => item.id !== 'transfer' || features.transfer)
  const classroom = Boolean(workspaceName && personalEmail && !teacher)
  const navigation = personalEmail ? [
    studioNavigation[0],
    ...(classroom ? [{ id: 'tasks' as const, title: 'My assignments', Icon: ClipboardCheck }] : []),
    { id: 'practice', title: 'Practise', Icon: Target },
    { id: 'history', title: 'My exams', Icon: BookOpen },
    { id: 'progress', title: 'Progress', Icon: History },
    { id: 'settings', title: 'My Account', Icon: Settings },
  ] as const : available
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [route, setRoute] = useState<Location>({ view: 'home' })
  const [level, setLevel] = useState(accountLevel)
  const student = Boolean(personalEmail) && !teacher
  const spec = levelOf(level)
  const [status, setStatus] = useState<Status>()
  const [runs, setRuns] = useState<Run[]>([])
  const [refresh, setRefresh] = useState(0)
  const [reset, setReset] = useState<{ id: string; paper: Paper; part?: number }>()
  const [resetError, setResetError] = useState('')
  const [deleting, setDeleting] = useState<Run>()
  const [deleteError, setDeleteError] = useState('')
  const [trend, setTrend] = useState<Trend[]>([])
  const [error, setError] = useState('')
  const [runView, setRunView] = useState<RunView>()
  const [attempt, setAttempt] = useState<Attempt>()
  const selection = PAPER_IDS.find(paper => route.id === paper) ?? 'reading'
  const [dialog, setDialog] = useState<{ scope: Scope; title: string }>()
  const [open, setOpen] = useState(false)
  const [working, setWorking] = useState(false)

  const loadStatus = useCallback(async () => {
    const data = await api<Status>('studio-status')
    if (student && data.level && data.level !== accountLevel) window.location.replace('/')
    else setStatus(data)
    return data
  }, [accountLevel, student])
  const [waiting, setWaiting] = useState<Assigned[]>([])
  const loadRuns = useCallback(async () => {
    setRuns(await api<Run[]>('runs'))
    // Material a teacher opened that the student has not started yet.
    if (classroom) setWaiting(await api<Assigned[]>('teaching/assigned'))
  }, [classroom])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', escape)
    const locationChanged = () => { setOpen(false); setReset(undefined); setError(''); setAttempt(undefined); setRunView(undefined); setRoute(fromLocation()) }
    locationChanged()
    window.addEventListener('popstate', locationChanged)
    return () => {
      window.removeEventListener('popstate', locationChanged)
      window.removeEventListener('keydown', escape)
    }
  }, [])

  const go = useCallback((view: Page, id?: string) => {
    const query = new URLSearchParams()
    if (view !== 'home') query.set('view', view)
    if (id) query.set('id', id)
    if (location.search.slice(1) !== query.toString()) history.pushState(null, '', query.size ? '?' + query.toString() : location.pathname)
    if (view !== 'attempt') setAttempt(undefined)
    if (view !== 'run') setRunView(undefined)
    setError(''); setOpen(false); setRoute({ view, id }); window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => { void loadStatus().catch(e => setError(message(e))) }, [loadStatus])
  useEffect(() => {
    if (!student) return
    let active = true
    let refreshing = false
    async function sync() {
      if (refreshing || document.visibilityState === 'hidden') return
      refreshing = true
      try {
        const status = await loadStatus()
        if (active && status.level === accountLevel && ['home', 'tasks', 'history', 'practice'].includes(route.view)) await loadRuns()
      } catch { /* The next refresh can retry without interrupting practice. */ }
      finally { refreshing = false }
    }
    const interval = setInterval(sync, 15_000)
    window.addEventListener('focus', sync)
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', sync) }
  }, [accountLevel, loadRuns, loadStatus, route.view, student])
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    async function read() {
      try {
        if (['home', 'tasks', 'history', 'progress', 'practice', 'transfer'].includes(route.view)) await loadRuns()
        if (route.view === 'history' || route.view === 'progress') {
          const data = await api<Trend[]>('progress')
          if (alive) setTrend(data)
        }
        if (route.view === 'settings') await loadStatus()
        if (route.view === 'run' && route.id) {
          const data = await api<RunView>('runs/' + route.id)
          if (alive) setRunView(data)
          if (alive && isGenerating(data.run)) timer = setTimeout(read, 1400)
        }
        if (route.view === 'attempt' && route.id) {
          const data = await api<Attempt>('attempts/' + route.id)
          if (alive) setAttempt(data)
        }
        failures = 0
      } catch (e) {
        if (!alive) return
        // A generating exam is polled until it finishes, so a single failed request should retry before showing an error.
        if (route.view === 'run' && ++failures < 6) timer = setTimeout(read, Math.min(8000, 1400 * 2 ** failures))
        else setError(message(e))
      }
    }
    void read()
    return () => { alive = false; clearTimeout(timer) }
  }, [route.view, route.id, loadRuns, loadStatus, refresh])

  useEffect(() => {
    if (route.view !== 'attempt' || attempt?.id !== route.id || attempt?.state !== 'grading') return
    const id = route.id
    let alive = true
    let handle: ReturnType<typeof setTimeout>
    let failures = 0
    const poll = async () => {
      try {
        const updated = await api<Attempt>('attempts/' + id)
        if (!alive) return
        failures = 0
        setAttempt(updated)
        if (updated.state === 'grading') handle = setTimeout(poll, 800)
      } catch (e) {
        if (!alive) return
        // One network blip must not leave the spinner running forever. Back off, then give up with a message.
        if (++failures < 6) handle = setTimeout(poll, Math.min(8000, 800 * 2 ** failures))
        else setError(message(e))
      }
    }
    handle = setTimeout(poll, 800)
    return () => { alive = false; clearTimeout(handle) }
  }, [route.view, route.id, attempt?.id, attempt?.state])

  async function create(source: Source, scope: Scope, level?: string) {
    setWorking(true)
    try {
      const result = await api<Run>('runs', 'POST', { scope, source, ...(level ? { level } : {}) })
      setDialog(undefined)
      go('run', result.id)
      await loadStatus()
    } finally { setWorking(false) }
  }

  async function startAssigned(item: Assigned) {
    setWorking(true)
    try {
      const { runId } = await api<{ runId: string }>('teaching/assigned/' + item.id + '/start', 'POST', {})
      go('run', runId)
    } catch (e) { setError(message(e)); void loadRuns().catch(() => undefined) }
    finally { setWorking(false) }
  }

  async function openAttempt(run: Run, paper: Paper, timed: boolean) {
    setWorking(true)
    try {
      const existing = run.attempts.find(item => item.paper === paper)
      if (existing) { go('attempt', existing.id); return }
      const result = await api<Attempt>('runs/' + run.id + '/start', 'POST', { paper, timed })
      setAttempt(result); go('attempt', result.id)
    } catch (e) { setError(message(e)) }
    finally { setWorking(false) }
  }

  async function reuse(runId: string, scope?: Scope) {
    setWorking(true)
    try {
      const result = await api<Run>('runs/' + runId + '/reuse', 'POST', scope ? { scope } : {})
      setDialog(undefined)
      go('run', result.id)
    } catch (e) {
      if (scope) throw e
      setError(message(e))
    }
    finally { setWorking(false) }
  }

  function confirmReset(id: string, paper: Paper, part?: number) {
    setResetError('')
    setReset({ id, paper, part })
  }

  async function resetAttempt() {
    if (!reset || working) return
    setWorking(true)
    try {
      const result = await api<Attempt>('attempts/' + reset.id + '/reset', 'POST', { part: reset.part })
      setReset(undefined)
      setAttempt(result)
      go('attempt', result.id)
    } catch (e) { setResetError(message(e)) }
    finally { setWorking(false) }
  }

  async function removeExam() {
    if (!deleting || working) return
    setWorking(true)
    try {
      const { deleted, attemptIds } = await api<{ deleted: string[]; attemptIds: string[] }>('runs/' + deleting.materialId, 'DELETE')
      try { for (const id of attemptIds) localStorage.removeItem('b2-speaking-' + id) } catch { /* Storage may be disabled. */ }
      setRuns(current => current.filter(run => !deleted.includes(run.id)))
      setDeleting(undefined)
      if (route.view === 'run') go('history')
      setRefresh(current => current + 1)
    } catch (e) { setDeleteError(message(e)) }
    finally { setWorking(false) }
  }

  const openNew = (scope: Scope, title: string) => setDialog({ scope, title })
  const activeRun = route.id && runView?.run.id === route.id ? runView : undefined
  const activeAttempt = route.id && attempt?.id === route.id ? attempt : undefined
  const activeLevel = levelOf(activeRun?.run.level ?? activeAttempt?.level ?? level)
  const resetPaper = reset && activeLevel.papers[reset.paper]
  const resetPart = reset?.part && resetPaper ? resetPaper.parts[reset.part - 1] : undefined
  const saved = status?.usage?.budget ?? 5
  const exams = runs.filter(run => run.scope.mode === 'exam')
  const assigned = student ? runs.filter(run => run.sent) : []
  const active = runs.flatMap(run => run.attempts.filter(item => item.state === 'active').map(item => ({ run, item })))[0]
  const pending = [...waiting].sort((a, b) => (a.dueAt || '9999').localeCompare(b.dueAt || '9999'))
  const taskPage = route.view === 'tasks'
  const displayWaiting = taskPage ? pending : pending.slice(0, 3)
  const displayAssigned = taskPage ? assigned : assigned.filter(run => runState(run) !== 'Marked').slice(0, 3)
  const library = student ? runs : exams
  const matches = library.filter(run => {
    const state = runState(run)
    const category = state === 'Marked' ? 'Completed' : run.attempts.length ? 'In progress' : 'Pending'
    const label = [run.sent?.title, run.sent?.teacher, run.level, reference(run), run.scope.paper, t(state)].join(' ')
    return (filter === 'All' || category === filter) && label.toLowerCase().includes(query.trim().toLowerCase())
  })
  const recentExams = exams.filter(run => !student || !run.sent)
  const savedPractice = student && status?.partsOnly ? runs.filter(run => run.scope.mode !== 'exam' && !run.sent) : []
  const full = activeRun?.run.scope.mode === 'exam' || activeAttempt?.mode === 'exam'
  const activeNav = route.view === 'run' || route.view === 'attempt' ? full ? 'history' : 'practice' : route.view

  const pageTitle = navigation.find(item => item.id === activeNav)?.title ?? 'Home'
  useEffect(() => {
    document.title = t(pageTitle) + ' · LevelReady'
  }, [pageTitle, t])
  return <div className="shell">
    {open && <button className="menu-shade" aria-label={t('Close')} onClick={() => setOpen(false)} />}
    <aside className={'sidebar ' + (open ? 'sidebar-open' : '')}>
      <button className="brand" onClick={() => go('home')}><img className="brand-mark" src="/levelready.svg" width="46" height="46" alt="" /><span>LevelReady<span className="brand-sub">{t("EXAM PRACTICE")}</span></span></button>
      <nav aria-label={t("Main navigation")}>{navigation.map(({ id, title, Icon }) =>
        <button key={id} onClick={() => go(id)} className={'nav-link ' + (activeNav === id ? 'selected' : '')} aria-current={activeNav === id ? 'page' : undefined}><Icon size={19} />{t(title)}</button>)}</nav>
      <div className="sidebar-bottom">
        <button className="status-card" onClick={() => go('settings')}>
          <span className={'status-dot ' + (status?.ai ? 'online' : '')} />
          {personalEmail
            ? <span><strong>{workspaceName ?? t('Personal Workspace')}</strong><small>{personalEmail}</small></span>
            : <span><strong>{status?.ai ? 'API key configured' : 'Demo mode'}</strong><small>{status?.ai ? 'Monthly budget ' + eur(saved) : 'No API key needed'}</small></span>}<ChevronRight size={15} />
        </button>
        <span className="sidebar-caption">{t("Independent simulator")}</span>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle icon-button" onClick={() => setOpen(!open)} aria-label={t("Toggle navigation")} aria-expanded={open}><LayoutGrid size={21} /></button>
        <div className="breadcrumbs"><span>LevelReady</span><ChevronRight size={14} /><strong>{t(pageTitle)}</strong></div>
        <ThemeSwitch />
        {classroom && <NotificationBell />}
        {personalEmail
          ? <AccountMenu email={personalEmail} name={displayName} />
          : <button className="top-help" onClick={() => go('settings')}><CircleHelp size={18} /><span>{t("Help & settings")}</span></button>}
      </header>
      <main className="main">
        {error && <Notice error>{t(error)} <button className="text-button" onClick={() => setError('')}>{t('Close')}</button></Notice>}
        {route.view === 'home' && <>
          {student && active && <button className="resume-card" onClick={() => go('attempt', active.item.id)}>
            <Play size={22} /><span><strong>{t('Continue where you left off')}</strong>
              <small>{active.run.sent?.title ?? reference(active.run)} · {t(spec.papers[active.item.paper].label)}</small></span><ArrowRight />
          </button>}
          <section className={'hero' + (student && (active || pending.length) ? ' hero-compact' : '')}>
            <div className="hero-copy">
              <div className="hero-tag"><span /> {teacher ? 'B1 · B2 · C1' : spec.examLong.toUpperCase()}</div>
              <h1>{teacher ? <>Create exams<br />for your students<span>.</span></> : <>{t('Your {level} exam,', { level: spec.code })}<br />{' '}{t('at your pace')}<span>.</span></>}</h1>
              <p>{t(teacher ? 'Generate a full exam or practise a paper or part at the level you choose.' : 'Take a full mock exam or focus on one skill. Review your answers and get a plan for your next session.')}</p>
              <div className="hero-actions">
                {!status?.partsOnly && <button className="btn btn-primary" onClick={() => openNew({ mode: 'exam' }, 'Generate full exam')}><Sparkles size={18} />{t("Generate full exam")}</button>}
                <button className={'btn ' + (status?.partsOnly ? 'btn-primary' : 'btn-ghost')} onClick={() => go('practice')}>{t("Practise a part")}{' '}<ArrowRight size={17} /></button>
              </div>
            </div>
            <div className="hero-graphic" aria-hidden="true">
              <div className="hero-orbit ring-one" /><div className="hero-orbit ring-two" /><div className="hero-orbit ring-three" />
              <div className="hero-sheet rear-sheet"><div /><div /><div /><div /></div>
              <div className="hero-sheet front-sheet"><div className="sheet-icon"><ClipboardCheck size={26} /></div><div className="sheet-lines"><i /><i /><i /></div><div className="sheet-check"><Check size={16} /><i /></div><div className="sheet-check second"><Check size={16} /><i /></div></div>
              <span className="graphic-icon graphic-mic"><Mic size={24} /></span><span className="graphic-icon graphic-book"><BookOpen size={24} /></span><span className="graphic-spark"><Sparkles size={23} /></span>
            </div>
          </section>
        </>}
        {classroom && (route.view === 'home' || taskPage) && <>
          {taskPage && <h1 className="tasks-title">{t('My assignments')}</h1>}
          {taskPage && !pending.length && !assigned.length && <div className="surface empty">{t('Your teacher’s assignments will appear here.')}</div>}
          {(displayAssigned.length > 0 || displayWaiting.length > 0) && <>

            {!taskPage && <div className="section-heading activity"><h2>{t('Assigned by your teacher')}</h2>
              <button className="text-button" onClick={() => go('tasks')}>{t('View all')} <ArrowRight size={16}/></button></div>}
            {displayWaiting.length > 0 && <div className="surface run-list">{displayWaiting.map(item => <article className="exam-group" key={item.id}>
              <div className="exam-actions"><button className="run-line" disabled={working} onClick={() => void startAssigned(item)}>
                <span className="paper-icon reading"><ClipboardCheck size={19} /></span>
                <span className="run-name"><strong>{item.title}</strong>
                  <small>{levelLabel(item.level)} · {t('From {teacher}', { teacher: item.teacher })}{item.dueAt ? ' · ' + t('due {date}', { date: item.dueAt }) : ''}{item.scope.paper ? ' · ' + t(levelOf(item.level).papers[item.scope.paper].label) : ''}</small></span>
                <span className="pill">{t('New')}</span><span className="text-button">{t('Start')} <ArrowRight size={15}/></span>
              </button></div>
            </article>)}</div>}
            {displayAssigned.length > 0 && <RunList runs={displayAssigned} onOpen={id => go('run', id)} />}
          </>}
        </>}
        {route.view === 'home' && <>
          <div className="section-heading"><div><h2>{t("What would you like to practise?")}</h2><p>{t("Choose a paper to browse its exercises.")}</p></div><button className="text-button more" onClick={() => go('practice')}>{t("Browse all parts")}{' '}<ArrowRight size={16} /></button></div>
          <div className="paper-grid">{PAPER_IDS.map(paper => <button key={paper} className="paper-card" onClick={() => go('practice', paper)}>
            <span className={'paper-icon ' + paper}><PaperIcon paper={paper} /></span>
            <span className="paper-name">{t(spec.papers[paper].label)}</span>
            <span className="paper-description">{t(spec.papers[paper].description)}</span>
            <span className="paper-footer"><span>{t('{n} parts', { n: spec.papers[paper].parts.length })} <span className="middot">·</span> {spec.papers[paper].minutes} min</span><ArrowUpRight /></span>
          </button>)}</div>
          {savedPractice.length > 0 && <>
            <div className="section-heading activity"><h2>{t("Recent practice")}</h2></div>
            <RunList runs={savedPractice} recent onOpen={id => go('run', id)} />
          </>}
          {(recentExams.length > 0 || (!assigned.length && !waiting.length && !status?.partsOnly)) && <>
            <div className="section-heading activity"><div><h2>{t("Recent exams")}</h2><p>{t("Resume an exam or review your results.")}</p></div>{exams.length > 0 && <button className="text-button more" onClick={() => go('history')}>{t("View all exams")}{' '}<ArrowRight size={16} /></button>}</div>
            {recentExams.length ? <RunList runs={recentExams} recent onOpen={id => go('run', id)} /> : <div className="empty-bar"><span className="paper-icon reading"><History size={22} /></span><div><strong>{t("Your saved exams will appear here")}</strong><p>{t("Try the full demo to explore the exam format.")}</p></div><button className="btn btn-outline" disabled={working} onClick={() => void create('demo', { mode: 'exam' }).catch(e => setError(message(e)))}>{t("Open demo")}{' '}<ArrowRight size={17} /></button></div>}
          </>}
        </>}
        {(route.view === 'progress' || route.view === 'history') && <>
          {route.view === 'progress' ? <Title eyebrow={spec.examLong} title={t('Progress')} info="Progress by skill"/> : <>
          <Title eyebrow="EXAM LIBRARY" title={t(student ? 'My exams' : 'Full exams')} info="Resume an exam or review your results." />
          {exams.length > 0 && !status?.partsOnly && <button className="btn btn-primary new-exam" onClick={() => openNew({ mode: 'exam' }, 'Generate full exam')}><Sparkles size={16}/>{t("Generate full exam")}</button>}
          {library.length > 0 && <div className="demo-form history-tools">
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label={t('Search exams')} placeholder={t('Search exams')}/>
            <Filters options={['All', 'Pending', 'In progress', 'Completed']} selected={filter} onChange={setFilter}/>
          </div>}
          </>}
          {route.view === 'progress' && !trend.length && <div className="surface empty">{t('Complete an exam to track your progress.')}</div>}
          {(route.view === 'progress' || !student) && trend.length > 0 && <section className="surface score-strip trend"><h2>{t("Progress by skill")}</h2><p className="score-note">{t("Latest estimate and change since the previous attempt.")}</p>
            <div className="score-grid">{trend.map(({ latest, previous }) => {
              const difference = latest.scale != null && previous?.scale != null ? latest.scale - previous.scale : null
              return <div key={latest.skill} className="score-item"><span>{t(latest.skill)}</span><strong>{latest.scale ?? (teacher ? '—' : '<' + spec.scalePoints[0])}</strong>
                <small>{difference === null ? t('{raw}/{max} raw marks', { raw: latest.raw, max: latest.max }) : t('{points} scale points', { points: (difference > 0 ? '+' : '') + difference })}</small></div>
            })}</div></section>}
          {route.view === 'history' && (library.length ? matches.length ? <RunList runs={matches} onDelete={setDeleting} onOpen={id => go('run', id)} /> : <p className="surface empty">{t('Nothing matches these filters yet.')}</p> : <div className="surface empty"><ClipboardCheck size={32} /><h2>{t("No saved exams yet")}</h2>{status?.partsOnly
            ? <button className="btn btn-primary" onClick={() => go('practice')}>{t("Practise a part")}{' '}<ArrowRight size={17} /></button>
            : <button className="btn btn-primary" onClick={() => openNew({ mode: 'exam' }, 'Generate full exam')}>{t("Create a full exam")}{' '}<ArrowRight size={17} /></button>}</div>)}
        </>}
        {route.view === 'practice' && <>
          <Title eyebrow="PRACTICE" title={t("Practice by part")} info="Choose a paper and an exercise. You can try the demo, generate new questions or use a saved exam." />
          {teacher && <div className="demo-form demo-actions"><LevelChoice level={level} onChange={setLevel} /></div>}
          <div className="practice-tabs" role="group" aria-label={t('Papers')}>{PAPER_IDS.map(paper => <button className={selection === paper ? 'on' : ''} key={paper} onClick={() => go('practice', paper)} aria-pressed={selection === paper}><PaperIcon paper={paper} size={19} />{t(spec.papers[paper].label)}</button>)}</div>
          <PracticeLibrary key={selection + ':' + level} paper={selection} level={level} runs={runs} onOpen={run => {
            const attempt = run.attempts[0]
            if (attempt) go('attempt', attempt.id)
            else go('run', run.id)
          }} onNew={openNew} />
        </>}
        {features.transfer && route.view === 'transfer' && !personalEmail && <>
          <Title eyebrow="BACKUP & RESTORE" title="Transfer" info="Move your exams and practice between computers."/>
          <Transfer key={route.id ?? 'library'} initial={route.id} runs={runs} hasKey={!!status?.ai} onRestore={() => Promise.all([loadRuns(), loadStatus()])}/>
        </>}
        {route.view === 'settings' && (personalEmail
          ? <WorkspaceAccount mode="account" email={personalEmail} workspaceName={workspaceName ?? t('Personal Workspace')} studentLocale={studentLocale} />
          : <>{features.transfer && <button className="btn btn-outline transfer-shortcut" onClick={() => go('transfer')}><ArrowLeftRight size={16}/> Import or export</button>}<Preferences status={status} refresh={loadStatus} setUsage={usage => status && setStatus({ ...status, usage })} /></>)}
        {route.view === 'run' && (activeRun ? <>
          <div className="run-toolbar">
            <button className="back" onClick={() => full ? go('history') : go('practice', activeRun.run.scope.paper)}><ArrowLeft size={17} />{t(full ? 'Full exams' : 'Practice by part')}</button>
            <div className="inline-actions">
              {onSendExam && activeRun.run.id === activeRun.run.materialId && !activeRun.run.sent &&
                activeRun.run.units.length === unitsFor(activeRun.run.scope, activeRun.run.level).length &&
                activeRun.run.units.length > 0 && activeRun.run.units.every(unit => unit.state === 'ready') &&
                <button className="btn btn-primary" onClick={() => onSendExam(activeRun.run)}><Send size={16}/> Send exam</button>}
              <PrintOptions run={activeRun.run}/>
              {features.transfer && !personalEmail && <button className="btn btn-outline" onClick={() => go('transfer', activeRun.run.id)}><ArrowLeftRight size={16}/> Export</button>}
            </div>
          </div>
          <Title eyebrow={(activeRun.run.source === 'demo' ? 'DEMO' : 'AI') + (full ? ' EXAM' : ' PRACTICE')}
            title={(activeRun.run.scope.paper ? t(activeLevel.papers[activeRun.run.scope.paper].label) : t('{exam} mock exam', { exam: activeLevel.exam })) + ' ' + reference(activeRun.run)}
            info={activeRun.run.scope.part && activeRun.run.scope.paper ? t('Part {n}', { n: activeRun.run.scope.part }) + ' · ' + t(activeLevel.papers[activeRun.run.scope.paper].parts[activeRun.run.scope.part - 1]?.title ?? '') : full ? 'Choose a paper to get started.' : 'Practise the whole paper in one session.'} />
          {full && <p className="exam-rules">{t('Each timer keeps counting below zero. Submit each paper when you’re ready.')}</p>}
          <RunStatus key={activeRun.run.id} value={activeRun} busy={working} onReset={confirmReset} onPrevious={id => go('attempt', id)} onStart={(paper, timed) => openAttempt(activeRun.run, paper, timed)}
            onRetry={async (paper, part) => {
              setError('')
              try { await api('runs/' + activeRun.run.id + '/retry', 'POST', { paper, part }) }
              catch (e) { setError(message(e)) }
              finally { setRefresh(current => current + 1) }
            }}
            onReuse={() => reuse(activeRun.run.id)} />
          {full && <button className="text-button danger delete-exam" onClick={() => setDeleting(activeRun.run)}><Trash2 size={16}/>{' '}{t("Delete exam")}</button>}
        </> : !error && <Notice><Spin />{' '}{t("Loading exam…")}</Notice>)}
        {route.view === 'attempt' && (activeAttempt ? <>
          <button className="back" onClick={() => go('run', activeAttempt.runId)}><ArrowLeft size={17} />{t("Back to overview")}</button>
          {activeAttempt.mode === 'exam' && activeAttempt.state !== 'active' &&
            <Delivery key={activeAttempt.id} attempt={activeAttempt} busy={working} onStart={openAttempt} onSummary={() => go('run', activeAttempt.runId)} />}
          {activeAttempt.state === 'active' ? <AttemptView key={activeAttempt.id} aiAvailable={!!status?.ai} managed={!!personalEmail} attempt={activeAttempt} onUpdate={setAttempt} />
            : activeAttempt.state === 'graded' ? <ReportView aiAvailable={!!status?.ai} managed={!!personalEmail} canSendToTeacher={status?.canSendToTeacher} attempt={activeAttempt} onReset={part => confirmReset(activeAttempt.id, activeAttempt.paper, part)} onUpdate={setAttempt} onOpen={id => go('attempt', id)} onPractice={openNew} />
            : <div className="surface empty">
              {activeAttempt.state === 'grading' ? <><Spin /><h2>{t('Marking {paper}', { paper: t(activeLevel.papers[activeAttempt.paper].short) })}</h2><p>{t('Your answers are saved. You can come back to this report later.')}</p></> : <>
                <ClipboardCheck size={32} /><h2>{t('Submission saved')}</h2><p>{t(activeAttempt.error ?? 'Marking is pending.')}</p>
                <button className="btn btn-primary" disabled={working} onClick={async () => {
                  setWorking(true)
                  try { setAttempt(await api<Attempt>('attempts/' + activeAttempt.id + '/retry', 'POST')) } catch (e) { setError(message(e)) } finally { setWorking(false) }
                }}><RotateCcw size={17} />{' '}{t("Retry marking")}</button>
              </>}
            </div>}
        </> : !error && <Notice><Spin />{' '}{t("Loading attempt…")}</Notice>)}
      </main>
    </div>
    {reset && resetPaper && <dialog className="surface modal exam-dialog" ref={element => { if (element && !element.open) element.showModal() }}
      aria-labelledby="reset-title" onCancel={event => { if (working) event.preventDefault() }} onClose={() => setReset(undefined)}>
      <h2 id="reset-title">{t('Reset {paper} {piece}?', { paper: t(resetPaper.short), piece: reset.part ? t('Part {n}', { n: reset.part }) : t('paper') })}</h2>
      <p>{resetPart ? t(resetPart.title) : t('All parts of {paper}', { paper: t(resetPaper.label) })} · <strong>{t('{n} minutes', { n: resetPart?.minutes ?? resetPaper.minutes })}</strong></p>
      <p>{t('You’ll start with the same material and a fresh timer.')} {t(reset.part ? 'Your other parts will stay as they are.' : 'Your other papers will stay as they are.')} {t('Your previous report will be saved.')}</p>
      <p>{t('Submitting updates your exam score.')}{reset.paper === 'listening' && ' ' + t('You’ll have two plays per recording again.')}</p>
      {resetError && <Notice error>{t(resetError)}</Notice>}
      <div className="inline-actions"><button className="btn btn-outline" disabled={working} onClick={e => e.currentTarget.closest('dialog')?.close()}>{t("Cancel")}</button>
        <button className="btn btn-primary" disabled={working} onClick={() => void resetAttempt()}>{working ? <Spin/> : <RotateCcw size={16}/>}{' '}{t("Reset and start")}</button></div>
    </dialog>}
    {deleting && <dialog className="surface modal exam-dialog" ref={element => { if (element && !element.open) element.showModal() }}
      aria-labelledby="delete-title" onCancel={event => { if (working) event.preventDefault() }} onClose={() => { setDeleting(undefined); setDeleteError('') }}>
      <h2 id="delete-title">{t('Delete exam {ref}?', { ref: reference(deleting) })}</h2>
      <p>{t("This permanently deletes all four papers, retakes, linked practice, answers, reports and recordings.")}{personalEmail ? '' : ' Generation will stop. API charges already incurred still count towards your budget.'}</p>
      {deleteError && <Notice error>{t(deleteError)}</Notice>}
      <div className="inline-actions"><button className="btn btn-outline" disabled={working} onClick={e => e.currentTarget.closest('dialog')?.close()}>{t("Cancel")}</button>
        <button className="btn btn-danger" disabled={working} onClick={() => void removeExam()}>{working ? <Spin/> : <Trash2 size={16}/>}{' '}{t("Delete exam")}</button></div>
    </dialog>}
    {dialog && <GenerationDialog runs={runs} onReuse={reuse} onSettings={personalEmail ? undefined : () => { setDialog(undefined); go('settings') }} value={dialog} onClose={() => !working && setDialog(undefined)} onCreate={create} status={status} busy={working} level={level} onLevelChange={teacher && !dialog.scope.paper ? setLevel : undefined} />}
  </div>
}
function Delivery({ attempt, busy, onStart, onSummary }: {
  attempt: Attempt; busy: boolean; onStart: (run: Run, paper: Paper, timed: boolean) => void; onSummary: () => void
}) {
  const { t } = useStudentText()
  const [run, setRun] = useState<Run>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    if (attempt.mode === 'exam') api<RunView>('runs/' + attempt.runId).then(result => {
      if (active) setRun(result.run)
    }).catch(e => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [attempt.mode, attempt.runId])
  const next = run && PAPER_IDS.find(paper => {
    const units = run.units.filter(unit => unit.paper === paper)
    return units.length && units.every(unit => unit.state === 'ready') &&
      !run.attempts.some(item => item.paper === paper && item.state !== 'active')
  })
  const papers = levelOf(attempt.level).papers
  const action = run && next ? <button className="btn btn-primary" disabled={busy} onClick={() => onStart(run, next, true)}>
    {t(run.attempts.some(item => item.paper === next) ? 'Continue' : 'Start next paper')} · {t(papers[next].label)} <ArrowRight size={17} />
  </button> : attempt.mode === 'exam' && (run || error) && <button className="btn btn-primary" onClick={onSummary}>{t('Exam summary')}</button>
  return <div className="next-paper">{action}</div>

}

function PrintOptions({ run }: { run: Run }) {
  const { t } = useStudentText()
  const papers = [...new Set(run.units.map(unit => unit.paper))]
  const ready = run.units.every(unit => unit.state === 'ready')
  const graded = papers.every(paper => run.attempts.some(attempt => attempt.paper === paper && attempt.state === 'graded'))
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const versions = [
    { mode: 'blank', title: 'Blank exam', enabled: ready, help: ready ? 'Questions only' : 'Wait for all parts to finish' },
    { mode: 'solutions', title: 'With solutions', enabled: hasSolutions(run.units),
      help: !papers.some(p => p === 'reading' || p === 'listening') ? 'No fixed answers for this paper'
        : ready ? 'Answers for Reading and Listening' : 'Includes ready parts only' },
    { mode: 'corrected', title: 'With corrections', enabled: ready && graded, help: graded ? 'Your answers and feedback' : 'Finish and mark every paper first' },
  ]
  return <div ref={menu} className="print-menu" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <button ref={trigger} className="btn btn-outline" aria-expanded={open} aria-controls={open ? 'print-versions' : undefined}
      onClick={() => setOpen(current => !current)}><Printer size={16}/>{' '}{t("Print")}{' '}<ChevronDown size={15}/></button>
    {open && <div className="surface print-versions" id="print-versions" role="group" aria-label={t("Print or save as PDF")}>
      {versions.map(({ mode, title, enabled, help }) => {
        const label = <><strong>{t(title)}</strong><small>{t(help)}</small></>
        return enabled ? <a key={mode} href={'/api/print/' + run.id + '?mode=' + mode} target="_blank" rel="noopener noreferrer"
          onClick={() => setOpen(false)}>{label}</a> : <button key={mode} disabled>{label}</button>
      })}
    </div>}
  </div>
}

function ArrowUpRight() { return <ArrowDownRight className="corner-arrow" size={17} /> }

function Title({ eyebrow, title, info }: { eyebrow: string; title: string; info: string }) {
  const { t } = useStudentText()
  return <div className="page-title"><span className="eyebrow">{t(eyebrow)}</span><h1>{title}</h1><p>{t(info)}</p></div>
}

function reference(run: Run) {
  return '#' + run.materialNumber
}

function runState(run: Run) {
  if (run.units.some(unit => unit.state === 'error')) return 'Needs attention'
  if (run.units.some(unit => unit.state !== 'ready')) return 'Generating'
  if (!run.attempts.length) return 'Ready'
  if (run.attempts.some(item => item.state === 'submitted')) return 'Marking pending'
  if (run.attempts.some(item => item.state === 'grading')) return 'Marking'
  return run.attempts.filter(item => item.state === 'graded').length === (run.scope.mode === 'exam' ? 4 : 1) ? 'Marked' : 'In progress'
}

function RunList({ runs, onOpen, onDelete, recent }: { runs: Run[]; onDelete?: (run: Run) => void; onOpen: (id: string) => void; recent?: boolean }) {
  const { t, intlLocale } = useStudentText()
  const groups = new Map<string, Run[]>()
  for (const run of runs) {
    const key = run.scope.mode === 'exam' ? run.materialId : run.id
    const group = groups.get(key) ?? []
    group.push(run)
    groups.set(key, group)
  }
  return <div className="surface run-list">{[...groups.values()].slice(0, recent ? 3 : undefined).map(group => {
    const latest = group[0]
    const marked = latest.attempts.filter(item => item.state === 'graded').length
    const fullExam = latest.scope.mode === 'exam'
    const material = latest.scope.paper ? levelOf(latest.level).papers[latest.scope.paper] : undefined
    const practice = material ? ' · ' + t(latest.scope.part ? material.parts[latest.scope.part - 1]?.title ?? '' : material.label) : ''
    return <article className="exam-group" key={latest.id}>
      <div className="exam-actions"><button className="run-line" onClick={() => onOpen(latest.id)}>
        <span className="paper-icon reading"><ClipboardCheck size={19} /></span>
        <span className="run-name"><strong>{latest.sent?.title ?? (levelLabel(latest.level) + ' ' + reference(latest) + ' · ' + t(latest.source === 'demo' ? 'Demo' : 'AI') + practice)}</strong>
          <small>{latest.sent ? levelLabel(latest.level) + ' · ' + t('From {teacher}', { teacher: latest.sent.teacher }) + (latest.sent.dueAt ? ' · ' + t('due {date}', { date: latest.sent.dueAt }) + ' · ' : ' · ') : ''}{date(latest.createdAt, intlLocale)} · {t('Attempt {n}', { n: group.length })}{fullExam ? ' · ' + t('{done}/{total} papers marked', { done: marked, total: 4 }) : practice && latest.sent ? practice : ''}</small></span>
        <span className="pill">{t(runState(latest))}</span><ChevronRight size={19} />
      </button>
      {onDelete && fullExam && <button className="icon-button danger" title={t('Delete exam')} aria-label={t('Delete exam') + ' ' + reference(latest)} onClick={() => onDelete(latest)}><Trash2 size={17}/></button>}
      </div>
      {group.length > 1 && <details className="earlier"><summary>{t('Earlier attempts ({n})', { n: group.length - 1 })}</summary>
        {group.slice(1).map((run, index) => <button className="run-line" key={run.id} onClick={() => onOpen(run.id)}>
          {t('Attempt {n}', { n: group.length - index - 1 })} · {date(run.createdAt, intlLocale)} · {t(runState(run))} <ChevronRight size={16}/></button>)}
      </details>}
    </article>
  })}</div>
}

type PracticeProps = {
  paper: Paper; level: Level; runs: Run[]; onOpen: (run: Run) => void; onNew: (scope: Scope, title: string) => void
}

function PracticeLibrary({ paper, level, runs, onOpen, onNew }: PracticeProps) {
  const { t, intlLocale } = useStudentText()
  const [filter, setFilter] = useState('all')
  const [expanded, setExpanded] = useState(false)
  const sessions = runs.filter(run => run.scope.paper === paper)
  const filtered = sessions.filter(run => filter === 'all' || (run.scope.part ?? 0) === Number(filter))
  const recent = filtered.sort((a, b) => Number(runState(b) === 'In progress') - Number(runState(a) === 'In progress'))
  const spec = levelOf(level)
  const details = spec.papers[paper]
  const material = new Map(runs.map(run => [run.id, run]))
  const previous = new Set(runs.flatMap(run => run.attempts.flatMap(a => a.previousId ? [a.previousId] : [])))
  return <div className="practice-layout">
    <section className="practice-picker">
      <div className="practice-heading"><h2>{t("Choose an exercise")}</h2>
        <a href="#my-practice" className="text-button">{t('My practice ({n})', { n: sessions.length })} <ChevronDown size={15}/></a>
      </div>
      <div className="part-list surface">{details.parts.map(({ title, part, questions, task, minutes }) => {
        const label = t('Part {n}', { n: part }) + ' · ' + t(title)
        return <button key={title} aria-label={label} className="part-group part-row" aria-haspopup="dialog"
          onClick={() => onNew({ mode: 'exercise', paper, part }, label)}>
          <span className={'part-number ' + paper}>{part}</span>
          <span className="part-copy"><strong>{t(title)}</strong><small>{t(task)}</small></span>
          <span className="part-meta">{questions ? t('{n} questions', { n: questions }) : paper === 'writing' ? t(spec.writingLabel) : t('Speaking')} · {minutes} min</span>
          <ChevronRight size={18}/></button>
      })}</div>
      <button className="surface part-row whole-paper" aria-haspopup="dialog"
        onClick={() => onNew({ mode: 'paper', paper }, t('Practise {paper}', { paper: t(details.label) }))}>
        <span className={'part-number ' + paper}><PaperIcon paper={paper} size={18}/></span>
        <span className="part-copy"><strong>{t('Practise whole paper')}</strong><small>{t('Work through all {n} parts together.', { n: details.parts.length })}</small></span>
        <span className="part-meta">{details.minutes} min</span><ChevronRight size={18}/>
      </button>
    </section>
    <section className="practice-history" id="my-practice" tabIndex={-1}>
      <div className="practice-heading"><h2>{t("My practice")}</h2>
        {sessions.length > 0 && <select aria-label={t("Filter practice by part")} value={filter} onChange={e => { setFilter(e.target.value); setExpanded(false) }}>
          <option value="all">{t("All parts")}</option><option value="0">{t("Whole paper")}</option>
          {details.parts.map(({ part }) => <option key={part} value={part}>{t('Part {n}', { n: part })}</option>)}
        </select>}
      </div>
      <div className="surface practice-sessions">
        {!recent.length && <div className="empty"><History size={25}/><strong>{t('No {paper} practice here yet', { paper: t(details.short) })}</strong>
          <p>{t("Choose an exercise to start. Your saved answers and feedback will appear here.")}</p></div>}
        {recent.slice(0, expanded ? undefined : 5).map(run => {
          const state = runState(run)
          const attempt = run.attempts[0]
          const action = state === 'In progress' ? 'Resume' : state === 'Marked' ? 'View feedback' : state === 'Ready' ? 'Open' : state
          const part = run.scope.part
          const fromExam = material.get(run.materialId)?.scope.mode === 'exam'
          return <button key={run.id} className="session-row" onClick={() => onOpen(run)}>
            <strong>{run.sent?.title ?? (part ? t('Part {n}', { n: part }) + ' · ' + t(levelOf(run.level).papers[paper].parts[part - 1]?.title ?? '') : t(attempt && previous.has(attempt.id) ? 'Previous exam report' : 'Whole paper'))}</strong>
            <small>{levelLabel(run.level)} · {t(fromExam ? 'Exam' : 'Practice')} {reference(run)} · {t(run.source === 'demo' ? 'Demo' : 'AI')} · {new Date(run.createdAt).toLocaleString(intlLocale, { dateStyle: 'medium', timeStyle: 'short' })}</small>
            <span className="session-action"><span className="text-button">{t(action)} <ArrowRight size={15}/></span>
              {attempt && <small>{t('{time} elapsed', { time: formatTime(attempt.elapsed) })}</small>}</span>
          </button>
        })}
        {recent.length > 5 && <button className="text-button more-sessions" onClick={() => setExpanded(!expanded)}>{expanded ? t('Show fewer') : t('Show all {n} sessions', { n: recent.length })}</button>}
      </div>
    </section>
  </div>
}

function waitingForTopic(run: Run, unit: Run['units'][number]) {
  return unit.state === 'queued' && unit.paper === 'speaking' && unit.part === 4 &&
    run.units.some(item => item.paper === 'speaking' && item.part === 3 && item.state === 'error')
}

function isGenerating(run: Run) {
  return run.units.some(item => item.state === 'generating' || (item.state === 'queued' && !waitingForTopic(run, item)))
}

function RunStatus({ value, busy, onStart, onRetry, onReuse, onReset, onPrevious }: {
  value: RunView; busy: boolean; onReset: (id: string, paper: Paper, part?: number) => void; onPrevious: (id: string) => void
  onStart: (paper: Paper, timed: boolean) => void; onRetry: (paper: Paper, part: number) => Promise<void>; onReuse: () => void }) {
  const { t } = useStudentText()
  const { run } = value
  const papers = levelOf(run.level).papers
  const generating = isGenerating(run)
  const [retrying, setRetrying] = useState<string[]>([])
  async function retry(paper: Paper, part: number) {
    const key = paper + part
    setRetrying(items => [...items, key])
    try { await onRetry(paper, part) }
    finally { setRetrying(items => items.filter(item => item !== key)) }
  }
  const total = run.units.length
  const ready = run.units.filter(item => item.state === 'ready').length
  const failure = run.units.some(item => item.state === 'error')
  const [timed, setTimed] = useState(run.scope.mode === 'exam')
  if (run.scope.paper && ready === total) {
    const { paper, part } = run.scope
    const details = papers[paper]
    const minutes = (part && details.parts[part - 1]?.minutes) || details.minutes
    const attempt = run.attempts[0]
    return <>
      {value.skills.length > 0 && <ScoreStrip skills={value.skills} overall={value.overall} grade={value.grade} level={run.level} />}
      <section className="surface practice-start">
        <span className={'paper-icon ' + paper}><PaperIcon paper={paper}/></span>
        <div><h2>{attempt ? t(runState(run)) : part ? t('Ready to practise') : t('{ready} of {total} parts ready', { ready, total })}</h2>
          <p>{part ? t(details.parts[part - 1]?.task ?? '') : details.parts.map(item => t(item.title)).join(' · ')}</p>
          {attempt ? <span className="elapsed">{t('{time} elapsed', { time: formatTime(attempt.elapsed) })}</span> :
            <label className="check-label"><input type="checkbox" checked={timed} onChange={event => setTimed(event.target.checked)} />
              {t('Show countdown ({minutes} min)', { minutes })}</label>}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => onStart(paper, timed)}>
          {t(attempt?.state === 'graded' ? 'View feedback' : attempt?.state === 'submitted' || attempt?.state === 'grading' ? 'View marking' : attempt ? 'Continue' : 'Start')}<ArrowRight size={16}/>
        </button>
      </section>
      {attempt && <button className="btn btn-outline" disabled={busy} onClick={onReuse}><RotateCcw size={17}/>{' '}{t("Retake with saved material")}</button>}
    </>
  }
  return <>
    {value.skills.length > 0 && <ScoreStrip skills={value.skills} overall={value.overall} grade={value.grade} level={run.level} />}
    <div className="surface run-summary"><div className="summary-title"><div><h2>{t(run.scope.mode === 'exam' ? 'Exam material' : 'Preparing your practice')}</h2><p>{t('{ready} of {total} parts ready', { ready, total })}</p></div>{generating ? <span className="pill"><Spin /> {t('Generating')}</span> : failure ? <span className="pill danger">{t('Needs attention')}</span> : <span className="pill">{t(run.source === 'demo' ? 'Free demo' : 'AI generated')}</span>}</div><progress value={ready} max={total} aria-label={t('Parts ready')} />
      {run.attempts.length > 0 && <p className="elapsed">{t('Total time')} · {formatTime(run.attempts.reduce((sum, item) => sum + item.elapsed, 0))}</p>}
    </div>
    <div className="run-paper-list">{PAPER_IDS.filter(paper => run.units.some(item => item.paper === paper)).map(paper => {
      const details = papers[paper]
      const units = run.units.filter(item => item.paper === paper)
      const available = units.every(item => item.state === 'ready')
      const attempt = run.attempts.find(item => item.paper === paper)
      const canReset = available && run.scope.mode === 'exam' && attempt?.state === 'graded'
      return <section className="surface run-paper" key={paper}>
        <div className="run-paper-heading"><span className={'paper-icon ' + paper}><PaperIcon paper={paper} /></span><div><h2>{t(details.label)}</h2><p>{t(units.length === 1 ? '{n} part' : '{n} parts', { n: units.length })}{run.scope.mode === 'exam' ? ' · ' + details.minutes + ' min' : ''}
            {details.parts.some(part => part.questions) && ' · ' + t('{n} questions', { n: details.parts.reduce((sum, part) => sum + (part.questions ?? 0), 0) })}{attempt && ' · ' + t('{time} elapsed', { time: formatTime(attempt.elapsed) })}</p></div>
          <button className="btn btn-outline" disabled={!available || busy} onClick={() => onStart(paper, timed)}>{t(attempt?.state === 'graded' ? 'View feedback' : attempt?.state === 'submitted' || attempt?.state === 'grading' ? 'View marking' : attempt ? 'Continue' : 'Start')}<ArrowRight size={16} /></button></div>
        <ul className="unit-status">{units.map(item => <li key={item.part}>
          <span className={'unit-state ' + item.state}>{item.state === 'ready' ? <Check size={15} /> : item.state === 'generating' ? <Spin /> : <span />}</span>
          <span>{t('Part {n}', { n: item.part })}{details.parts[item.part - 1] && ' · ' + t(details.parts[item.part - 1].title)}{item.error && <small className="error-text">{t(item.error)}</small>}</span>
          {item.state === 'error'
            ? <button className="text-button" disabled={retrying.includes(paper + item.part)} onClick={() => void retry(paper, item.part)}
                aria-label={t('Retry {paper} Part {n}', { paper: t(details.short), n: item.part })}><RotateCcw size={15}/> {t('Retry')}</button>
            : canReset
            ? <button className="text-button" disabled={busy} onClick={() => onReset(attempt.id, paper, item.part)}
                aria-label={t('Reset {paper} Part {n}', { paper: t(details.short), n: item.part })}><RotateCcw size={15}/> {t('Reset part')}</button>
            : attempt?.restartPart && attempt.state === 'active'
            ? <small>{t(attempt.restartPart === item.part ? 'In progress' : 'Saved')}</small>
            : <small>{t(waitingForTopic(run, item) ? 'Waiting for Part 3' : ({ queued: 'Queued', generating: 'Generating', ready: 'Ready' })[item.state])}</small>}
        </li>)}</ul>
        {(canReset || attempt?.previousId) && <div className="inline-actions reset-actions">
          {canReset && <button className="text-button" disabled={busy} onClick={() => onReset(attempt.id, paper)}
            aria-label={t('Reset entire {paper} paper', { paper: t(details.short) })}><RotateCcw size={16}/> {t('Reset entire paper')}</button>}
          {attempt?.previousId && <button className="text-button" onClick={() => onPrevious(attempt.previousId!)}><History size={16}/>{' '}{t("Previous report")}</button>}
        </div>}
      </section>
    })}</div>
    {ready === total && run.attempts.length > 0 && <button className="btn btn-outline" disabled={busy} onClick={onReuse}><RotateCcw size={17} />{' '}{t("Retake with saved material")}</button>}
  </>
}

function Preferences({ status, setUsage, refresh }: { status?: Status; refresh: () => Promise<Status>; setUsage: (usage: Usage) => void }) {
  const [revision, setRevision] = useState(0)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  async function saveKey(value: string | null) {
    setBusy(true); setError(''); setNotice('')
    try {
      await api('api-key', 'POST', { key: value })
      setKey('')
      const updated = await refresh()
      setRevision(value => value + 1)
      setNotice(value ? 'API key saved. Access will be checked on first use.' : updated.ai ? 'Saved key removed. Using the server environment key.' : 'API key removed.')
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  const [amount, setAmount] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { if (status?.usage) setAmount(String(status.usage.budget)) }, [status])
  async function save(event: FormEvent) {
    event.preventDefault()
    setError(''); setNotice('')
    try { setUsage(await api<Usage>('budget', 'POST', { amount: Number(amount.replace(',', '.')) })); setNotice('Budget saved.') }
    catch (e) { setError(message(e)) }
  }
  return <><Title eyebrow="LOCAL SETTINGS" title="Settings" info="Manage your OpenAI API key and monthly spending limit." />
    {error && <Notice error>{error}</Notice>}{notice && <Notice>{notice}</Notice>}
    <div className="settings-grid">
      <section className="surface settings-card"><span className="paper-icon reading"><Sparkles size={22} /></span><h2>OpenAI</h2>
        <p>{status?.ai ? 'An API key is configured on this server.' : 'You can use the demo without an API key.'}</p>
        <form className="budget-form key-form" onSubmit={event => { event.preventDefault(); void saveKey(key) }}>
          <label>OpenAI API key<input autoComplete="off" type="password" spellCheck={false} required value={key} placeholder="sk-…" onChange={event => setKey(event.target.value)} /></label>
          <button type="submit" className="btn btn-primary" disabled={busy || !key.trim()}>{status?.savedKey ? 'Replace key' : 'Save key'}</button>
        </form>
        {status?.savedKey && <button type="button" className="text-button danger" disabled={busy} onClick={() => void saveKey(null)}>Remove saved key</button>}
        <p>Saved on this computer. The key stays on the local server after saving.</p>
        <p>API usage is billed separately from your ChatGPT subscription.</p><a className="text-button" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">Manage OpenAI keys <ArrowRight size={16} /></a>
      </section>
      <section className="surface settings-card"><span className="paper-icon listening"><Settings size={22} /></span><h2>Monthly budget</h2>
        <p>The app checks your available budget before generating, transcribing, marking or starting live voice.</p>
        <form className="budget-form" onSubmit={save}><label>Amount in euros<input required inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} placeholder="5.00" /></label><button className="btn btn-primary" type="submit">Save</button></form>
        <p><strong>{eur(status?.usage?.used ?? 0)}</strong> spent · {eur(status?.usage?.reserved ?? 0)} reserved</p>
      </section>
    </div>
    {status && <ModelSettings key={revision} enabled={status.ai} onSaved={refresh} />}
    <section className="surface usage-card"><h2>Usage this month</h2><p>These are local estimates. Check your OpenAI account for actual charges. Reference prices as of {status?.pricesAsOf ?? '25/12/2026'}.</p>
      {status?.usage?.events.length ? <div className="usage-list">{status.usage.events.map((item, index) => <div key={item.at + index}><span>{item.kind}<small>{item.state === 'metered' ? 'Recorded usage' : item.state === 'reserved' ? 'In progress' : 'Estimated'}</small></span><strong>{eur(item.amount)}</strong></div>)}</div> : <p>No paid activity recorded yet.</p>}
    </section>
  </>
}

function LevelChoice({ level, onChange, disabled }: { level: Level; onChange: (level: Level) => void; disabled?: boolean }) {
  return <label className="level-choice">Exam level<select aria-label="Exam level" value={level} onChange={event => onChange(event.target.value as Level)} disabled={disabled}>
    {LEVEL_IDS.map(id => <option key={id} value={id}>{levelLabel(id)}</option>)}
  </select></label>
}

function GenerationDialog({ runs, onReuse, onSettings, value, busy, onClose, onCreate, status, level, onLevelChange }: {
  runs: Run[]; onReuse: (id: string, scope: Scope) => Promise<void>
  onSettings?: () => void; value: { scope: Scope; title: string }; busy: boolean; onClose: () => void; onCreate: (source: Source, scope: Scope, level: Level) => Promise<void>; status?: Status; level: Level; onLevelChange?: (level: Level) => void }) {
  const { t, intlLocale } = useStudentText()
  const [estimate, setEstimate] = useState<number>()
  const [error, setError] = useState('')
  const { scope } = value
  const practice = scope.mode === 'exercise' || scope.mode === 'paper'
  const sources = practice ? runs.filter(run => {
    if (run.id !== run.materialId || run.level !== level) return false
    const generatedExercise = scope.mode === 'exercise' && run.source === 'ai' &&
      run.scope.paper === scope.paper && run.scope.part === scope.part
    if (run.scope.mode !== 'exam' && !generatedExercise) return false
    const units = run.units.filter(u => u.paper === scope.paper && (!scope.part || u.part === scope.part))
    return units.length === (scope.part ? 1 : partCount(level, scope.paper!)) && units.every(u => u.state === 'ready')
  }).sort((a, b) => Number(b.scope.mode === 'exam') - Number(a.scope.mode === 'exam')) : []
  const showEstimate = Boolean(onSettings)
  useEffect(() => {
    if (showEstimate) void api<{ generation: number }>('estimate', 'POST', scope).then(data => setEstimate(data.generation)).catch(e => setError(message(e)))
  }, [scope, showEstimate])
  async function select(source: Source) {
    setError('')
    try { await onCreate(source, scope, level) } catch (e) { setError(message(e)) }
  }
  return <dialog className="surface modal exam-dialog" aria-labelledby="modal-title" ref={element => { if (element && !element.open) element.showModal() }}
    onCancel={e => { if (busy) e.preventDefault() }} onClose={onClose} onClick={event => {
      if (event.target === event.currentTarget && !busy) {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }
    }}>
    {scope.paper ? <span className={'paper-icon ' + scope.paper}><PaperIcon paper={scope.paper}/></span> : <span className="paper-icon reading"><Sparkles size={24} /></span>}<h2 id="modal-title">{t(value.title)}</h2>
    <p>{practice ? t('Choose your material. You can set a timer before you start.') : scope.mode === 'exam' ? t('Create all four papers of a {exam} mock exam.', { exam: levelLabel(level) }) : t('Create material for the selected practice session.')}</p>
    {error && <Notice error>{t(error)}</Notice>}
    {onLevelChange && <div className="demo-form"><LevelChoice level={level} onChange={onLevelChange} disabled={busy} /></div>}
    <div className="modal-choices">
      <button type="button" className="option-toggle" disabled={busy || !status?.ai || status.canGenerate === false} onClick={() => void select('ai')}><Sparkles size={19} /><span><strong>{t(onSettings ? 'Generate with OpenAI' : 'Create new material with AI')}</strong><small>{!onSettings ? t(status?.canGenerate === false ? 'Your teacher has turned this off. Use the material your teacher opens for you, or the demo.' : status?.ai ? 'New questions and audio, made for you.' : 'Not available for your account right now. You can use the demo material.')
  : status?.ai ? showEstimate ? 'Estimated generation cost ' + (estimate !== undefined ? eur(estimate) : 'calculating…') + (status.models?.synthesis === localModel ? '. Local voices are free and can take several minutes to generate.' : '.') + ' Speaking and marking may incur additional API charges.' : 'Generate new practice material.' : 'Add an API key in Settings to use this option.'}</small></span>{busy ? <Spin /> : <ChevronRight size={17} />}</button>
      <button type="button" className="option-toggle" disabled={busy} onClick={() => void select('demo')} autoFocus><Play size={19} /><span><strong>{t("Use demo material")}</strong><small>{t("Ready to practise · €0")}</small></span><ChevronRight size={17} /></button>
    </div>
    {practice && <section className="practice-sources">
      <h3>{t("Use saved material")}</h3>
      <p>{t(sources.length ? 'Start a separate practice session. Your original answers and scores stay unchanged.' : scope.part ? 'Saved exams and AI exercises for this part will appear here when ready.' : 'Saved exams will appear here when the selected material is ready.')}</p>
      <div className="source-list">{sources.map(source => <button className="run-line" type="button" key={source.id} disabled={busy}
        onClick={() => { setError(''); void onReuse(source.id, scope).catch(e => setError(message(e))) }}>
        <span className="run-name"><strong>{t(source.scope.mode === 'exam' ? 'From exam {ref}' : 'From exercise {ref}', { ref: reference(source) })}</strong>
          <small>{t(source.source === 'demo' ? 'Demo' : 'AI')} · {date(source.createdAt, intlLocale)}</small></span><ArrowRight size={17}/>
      </button>)}</div>
    </section>}
    {!status?.ai && onSettings && <button className="btn btn-outline key-link" onClick={onSettings} disabled={busy}>Add API key</button>}<button className="text-button" onClick={onClose} disabled={busy}>{t("Cancel")}</button>
  </dialog>
}
