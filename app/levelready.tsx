'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowLeftRight, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, FileText, Headphones, History, LayoutGrid, LoaderCircle, Mic, Play, Printer, RotateCcw, Settings, Sparkles, Target, Trash2 } from 'lucide-react'
import { COUNTS, PAPERS, PAPER_IDS, eur, formatTime, hasSolutions, timings, type Attempt, type Paper, type Run, type Scope, type Score, type Source, type Usage } from '../lib/exam'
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

type Page = 'home' | 'history' | 'practice' | 'settings' | 'transfer' | 'run' | 'attempt'
type Location = { view: Page; id?: string }
type Status = { ai: boolean; canSendToTeacher?: boolean; partsOnly?: boolean; savedKey?: boolean; usage?: Usage; pricesAsOf?: string; models?: Record<string, string> }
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
const pages: Page[] = (['home', 'history', 'practice', 'settings', 'transfer', 'run', 'attempt'] as Page[]).filter(page => page !== 'transfer' || features.transfer)

function fromLocation(): Location {
  const query = new URLSearchParams(location.search)
  const view = query.get('view') as Page | null
  return { view: view && pages.includes(view) ? view : 'home', id: query.get('id') ?? undefined }
}
function date(value: string) { return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }
export function PaperIcon({ paper, size = 22 }: { paper: Paper; size?: number }) { const Icon = icons[paper]; return <Icon size={size} strokeWidth={1.8} /> }
export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) { return <div className={'notice ' + (error ? 'notice-error' : '')} role={error ? 'alert' : 'status'}>{children}</div> }
export function Spin() { return <LoaderCircle size={17} className="spin" /> }

export default function B2Ready({ personalEmail, workspaceName = 'Personal Workspace', displayName, teacher = false }: { personalEmail?: string; workspaceName?: string; displayName?: string; teacher?: boolean }) {
  const available = studioNavigation.filter(item => item.id !== 'transfer' || features.transfer)
  const navigation = personalEmail ? available.filter(item => item.id !== 'transfer').map(item =>
    item.id === 'settings' ? { ...item, title: 'My Account' } : item) : available
  const [route, setRoute] = useState<Location>({ view: 'home' })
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

  const loadStatus = useCallback(async () => { const data = await api<Status>('studio-status'); setStatus(data); return data }, [])
  const loadRuns = useCallback(async () => setRuns(await api<Run[]>('runs')), [])

  useEffect(() => {
    const locationChanged = () => { setReset(undefined); setError(''); setAttempt(undefined); setRunView(undefined); setRoute(fromLocation()) }
    locationChanged()
    window.addEventListener('popstate', locationChanged)
    return () => window.removeEventListener('popstate', locationChanged)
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
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    async function read() {
      try {
        if (route.view === 'home' || route.view === 'history' || route.view === 'practice' || route.view === 'transfer') await loadRuns()
        if (route.view === 'history') {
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
  const saved = status?.usage?.budget ?? 5
  const exams = runs.filter(run => run.scope.mode === 'exam')
  const full = activeRun?.run.scope.mode === 'exam' || activeAttempt?.mode === 'exam'
  const activeNav = route.view === 'run' || route.view === 'attempt' ? full ? 'history' : 'practice' : route.view

  return <div className="shell">
    <aside className={'sidebar ' + (open ? 'sidebar-open' : '')}>
      <button className="brand" onClick={() => go('home')}><img className="brand-mark" src="/levelready.svg" width="46" height="46" alt="" /><span>LevelReady<span className="brand-sub">EXAM PRACTICE</span></span></button>
      <nav aria-label="Main navigation">{navigation.map(({ id, title, Icon }) =>
        <button key={id} onClick={() => go(id)} className={'nav-link ' + (activeNav === id ? 'selected' : '')} aria-current={activeNav === id ? 'page' : undefined}><Icon size={19} />{title}</button>)}</nav>
      <div className="sidebar-bottom">
        <button className="status-card" onClick={() => go('settings')}>
          <span className={'status-dot ' + (status?.ai ? 'online' : '')} />
          {personalEmail
            ? <span><strong>{workspaceName}</strong><small>{personalEmail}</small></span>
            : <span><strong>{status?.ai ? 'API key configured' : 'Demo mode'}</strong><small>{status?.ai ? 'Monthly budget ' + eur(saved) : 'No API key needed'}</small></span>}<ChevronRight size={15} />
        </button>
        <span className="sidebar-caption">Independent simulator</span>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle icon-button" onClick={() => setOpen(!open)} aria-label="Toggle navigation" aria-expanded={open}><LayoutGrid size={21} /></button>
        <div className="breadcrumbs"><span>LevelReady</span><ChevronRight size={14} /><strong>{navigation.find(item => item.id === activeNav)?.title ?? 'Home'}</strong></div>
        <ThemeSwitch />
        {personalEmail && <NotificationBell />}
        {personalEmail
          ? <AccountMenu email={personalEmail} name={displayName} />
          : <button className="top-help" onClick={() => go('settings')}><CircleHelp size={18} /><span>Help & settings</span></button>}
      </header>
      <main className="main">
        {error && <Notice error>{error} <button className="text-button" onClick={() => setError('')}>Close</button></Notice>}
        {route.view === 'home' && <>
          <section className="hero">
            <div className="hero-copy">
              <div className="hero-tag"><span /> CAMBRIDGE B2 FIRST</div>
              <h1>Your B2 exam,<br /> at your pace<span>.</span></h1>
              <p>Take a full mock exam or focus on one skill. Review your answers and get a plan for your next session.</p>
              <div className="hero-actions">
                {!status?.partsOnly && <button className="btn btn-primary" onClick={() => openNew({ mode: 'exam' }, 'Generate full exam')}><Sparkles size={18} />Generate full exam</button>}
                <button className={'btn ' + (status?.partsOnly ? 'btn-primary' : 'btn-ghost')} onClick={() => go('practice')}>Practise a part <ArrowRight size={17} /></button>
              </div>
            </div>
            <div className="hero-graphic" aria-hidden="true">
              <div className="hero-orbit ring-one" /><div className="hero-orbit ring-two" /><div className="hero-orbit ring-three" />
              <div className="hero-sheet rear-sheet"><div /><div /><div /><div /></div>
              <div className="hero-sheet front-sheet"><div className="sheet-icon"><ClipboardCheck size={26} /></div><div className="sheet-lines"><i /><i /><i /></div><div className="sheet-check"><Check size={16} /><i /></div><div className="sheet-check second"><Check size={16} /><i /></div></div>
              <span className="graphic-icon graphic-mic"><Mic size={24} /></span><span className="graphic-icon graphic-book"><BookOpen size={24} /></span><span className="graphic-spark"><Sparkles size={23} /></span>
            </div>
          </section>
          <div className="section-heading"><div><h2>What would you like to practise?</h2><p>Choose a paper to browse its exercises.</p></div><button className="text-button more" onClick={() => go('practice')}>Browse all parts <ArrowRight size={16} /></button></div>
          <div className="paper-grid">{PAPER_IDS.map(paper => <button key={paper} className="paper-card" onClick={() => go('practice', paper)}>
            <span className={'paper-icon ' + paper}><PaperIcon paper={paper} /></span>
            <span className="paper-name">{PAPERS[paper].label}</span>
            <span className="paper-description">{PAPERS[paper].description}</span>
            <span className="paper-footer"><span>{PAPERS[paper].parts.length} parts <span className="middot">·</span> {PAPERS[paper].minutes} min</span><ArrowUpRight /></span>
          </button>)}</div>
          <div className="section-heading activity"><div><h2>Recent exams</h2><p>Resume an exam or review your results.</p></div>{exams.length > 0 && <button className="text-button more" onClick={() => go('history')}>View all exams <ArrowRight size={16} /></button>}</div>
          {exams.length ? <RunList runs={exams} recent onOpen={id => go('run', id)} /> : <div className="empty-bar"><span className="paper-icon reading"><History size={22} /></span><div><strong>Your saved exams will appear here</strong><p>Try the full demo to explore the exam format.</p></div><button className="btn btn-outline" disabled={working} onClick={() => void create('demo', { mode: 'exam' }).catch(e => setError(message(e)))}>Open demo <ArrowRight size={17} /></button></div>}
        </>}
        {route.view === 'history' && <>
          <Title eyebrow="EXAM LIBRARY" title="Full exams" info="Your exams are saved on this computer. Resume an attempt, review your marks or retake the same material." />
          {exams.length > 0 && !status?.partsOnly && <button className="btn btn-primary new-exam" onClick={() => openNew({ mode: 'exam' }, 'Generate full exam')}><Sparkles size={16}/>Generate full exam</button>}
          {trend.length > 0 && <section className="surface score-strip trend"><h2>Progress by skill</h2><p className="score-note">Latest estimate and change since the previous attempt.</p>
            <div className="score-grid">{trend.map(({ latest, previous }) => {
              const difference = latest.scale != null && previous?.scale != null ? latest.scale - previous.scale : null
              return <div key={latest.skill} className="score-item"><span>{latest.skill}</span><strong>{latest.scale ?? '<122'}</strong>
                <small>{difference === null ? latest.raw + '/' + latest.max + ' raw marks' : (difference > 0 ? '+' : '') + difference + ' scale points'}</small></div>
            })}</div></section>}
          {exams.length ? <RunList runs={exams} onDelete={setDeleting} onOpen={id => go('run', id)} /> : <div className="surface empty"><ClipboardCheck size={32} /><h2>No saved exams yet</h2><button className="btn btn-primary" onClick={() => openNew({ mode: 'exam' }, 'Generate full exam')}>Create a full exam <ArrowRight size={17} /></button></div>}
        </>}
        {route.view === 'practice' && <>
          <Title eyebrow="PRACTICE" title="Practice by part" info="Choose a paper and an exercise. You can try the demo, generate new questions or use a saved exam." />
          <div className="practice-tabs" role="group" aria-label="Papers">{PAPER_IDS.map(paper => <button className={selection === paper ? 'on' : ''} key={paper} onClick={() => go('practice', paper)} aria-pressed={selection === paper}><PaperIcon paper={paper} size={19} />{PAPERS[paper].label}</button>)}</div>
          <PracticeLibrary key={selection} paper={selection} runs={runs} onOpen={run => {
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
          ? <WorkspaceAccount mode="account" email={personalEmail} workspaceName={workspaceName} />
          : <>{features.transfer && <button className="btn btn-outline transfer-shortcut" onClick={() => go('transfer')}><ArrowLeftRight size={16}/> Import or export</button>}<Preferences status={status} refresh={loadStatus} setUsage={usage => status && setStatus({ ...status, usage })} /></>)}
        {route.view === 'run' && (activeRun ? <>
          <div className="run-toolbar">
            <button className="back" onClick={() => full ? go('history') : go('practice', activeRun.run.scope.paper)}><ArrowLeft size={17} />{full ? 'Full exams' : 'Practice by part'}</button>
            <div className="inline-actions">
              <PrintOptions run={activeRun.run}/>
              {features.transfer && !personalEmail && <button className="btn btn-outline" onClick={() => go('transfer', activeRun.run.id)}><ArrowLeftRight size={16}/> Export</button>}
            </div>
          </div>
          <Title eyebrow={(activeRun.run.source === 'demo' ? 'DEMO' : 'AI') + (full ? ' EXAM' : ' PRACTICE')} title={(activeRun.run.scope.paper ? PAPERS[activeRun.run.scope.paper].label : 'B2 First mock exam') + ' ' + reference(activeRun.run)} info={activeRun.run.scope.part && activeRun.run.scope.paper ? 'Part ' + activeRun.run.scope.part + ' · ' + PAPERS[activeRun.run.scope.paper].parts[activeRun.run.scope.part - 1] : full ? 'Choose a paper to get started.' : 'Practise the whole paper in one session.'} />
          <RunStatus key={activeRun.run.id} value={activeRun} busy={working} onReset={confirmReset} onPrevious={id => go('attempt', id)} onStart={(paper, timed) => openAttempt(activeRun.run, paper, timed)}
            onRetry={async (paper, part) => {
              setError('')
              try { await api('runs/' + activeRun.run.id + '/retry', 'POST', { paper, part }) }
              catch (e) { setError(message(e)) }
              finally { setRefresh(current => current + 1) }
            }}
            onReuse={() => reuse(activeRun.run.id)} />
          {full && <button className="text-button danger delete-exam" onClick={() => setDeleting(activeRun.run)}><Trash2 size={16}/> Delete exam</button>}
        </> : !error && <Notice><Spin /> Loading exam…</Notice>)}
        {route.view === 'attempt' && (activeAttempt ? <>
          <button className="back" onClick={() => go('run', activeAttempt.runId)}><ArrowLeft size={17} />Back to overview</button>
          {activeAttempt.state === 'active' ? <AttemptView key={activeAttempt.id} aiAvailable={!!status?.ai} managed={!!personalEmail} attempt={activeAttempt} onUpdate={setAttempt} />
            : activeAttempt.state === 'graded' ? <ReportView aiAvailable={!!status?.ai} managed={!!personalEmail} canSendToTeacher={status?.canSendToTeacher} attempt={activeAttempt} onReset={part => confirmReset(activeAttempt.id, activeAttempt.paper, part)} onUpdate={setAttempt} onOpen={id => go('attempt', id)} onPractice={openNew} />
            : <div className="surface empty">
              {activeAttempt.state === 'grading' ? <><Spin /><h2>Marking {PAPERS[activeAttempt.paper].short}</h2><p>Your answers are saved. You can come back to this report later.</p></> : <>
                <ClipboardCheck size={32} /><h2>Submission saved</h2><p>{activeAttempt.error ?? 'Marking is pending.'}</p>
                <button className="btn btn-primary" disabled={working} onClick={async () => {
                  setWorking(true)
                  try { setAttempt(await api<Attempt>('attempts/' + activeAttempt.id + '/retry', 'POST')) } catch (e) { setError(message(e)) } finally { setWorking(false) }
                }}><RotateCcw size={17} /> Retry marking</button>
              </>}
            </div>}
        </> : !error && <Notice><Spin /> Loading attempt…</Notice>)}
      </main>
    </div>
    {reset && <dialog className="surface modal exam-dialog" ref={element => { if (element && !element.open) element.showModal() }}
      aria-labelledby="reset-title" onCancel={event => { if (working) event.preventDefault() }} onClose={() => setReset(undefined)}>
      <h2 id="reset-title">Reset {PAPERS[reset.paper].short} {reset.part ? 'Part ' + reset.part : 'paper'}?</h2>
      <p>{reset.part ? PAPERS[reset.paper].parts[reset.part - 1] : 'All parts of ' + PAPERS[reset.paper].label} · <strong>{reset.part ? timings[reset.paper][reset.part - 1] : PAPERS[reset.paper].minutes} minutes</strong></p>
      <p>You’ll start with the same material and a fresh timer. {reset.part ? 'Your other parts will stay as they are.' : 'Your other papers will stay as they are.'} Your previous report will be saved.</p>
      <p>Submitting updates your exam score.{reset.paper === 'listening' && ' You’ll have two plays per recording again.'}</p>
      {resetError && <Notice error>{resetError}</Notice>}
      <div className="inline-actions"><button className="btn btn-outline" disabled={working} onClick={e => e.currentTarget.closest('dialog')?.close()}>Cancel</button>
        <button className="btn btn-primary" disabled={working} onClick={() => void resetAttempt()}>{working ? <Spin/> : <RotateCcw size={16}/>} Reset and start</button></div>
    </dialog>}
    {deleting && <dialog className="surface modal exam-dialog" ref={element => { if (element && !element.open) element.showModal() }}
      aria-labelledby="delete-title" onCancel={event => { if (working) event.preventDefault() }} onClose={() => { setDeleting(undefined); setDeleteError('') }}>
      <h2 id="delete-title">Delete exam {reference(deleting)}?</h2>
      <p>This permanently deletes all four papers, retakes, linked practice, answers, reports and recordings.{personalEmail ? '' : ' Generation will stop. API charges already incurred still count towards your budget.'}</p>
      {deleteError && <Notice error>{deleteError}</Notice>}
      <div className="inline-actions"><button className="btn btn-outline" disabled={working} onClick={e => e.currentTarget.closest('dialog')?.close()}>Cancel</button>
        <button className="btn btn-danger" disabled={working} onClick={() => void removeExam()}>{working ? <Spin/> : <Trash2 size={16}/>} Delete exam</button></div>
    </dialog>}
    {dialog && <GenerationDialog runs={runs} onReuse={reuse} onSettings={personalEmail ? undefined : () => { setDialog(undefined); go('settings') }} value={dialog} onClose={() => !working && setDialog(undefined)} onCreate={create} status={status} busy={working} teacher={teacher} />}
  </div>
}
function PrintOptions({ run }: { run: Run }) {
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
      onClick={() => setOpen(current => !current)}><Printer size={16}/> Print <ChevronDown size={15}/></button>
    {open && <div className="surface print-versions" id="print-versions" role="group" aria-label="Print or save as PDF">
      {versions.map(({ mode, title, enabled, help }) => {
        const label = <><strong>{title}</strong><small>{help}</small></>
        return enabled ? <a key={mode} href={'/api/print/' + run.id + '?mode=' + mode} target="_blank" rel="noopener noreferrer"
          onClick={() => setOpen(false)}>{label}</a> : <button key={mode} disabled>{label}</button>
      })}
    </div>}
  </div>
}

function ArrowUpRight() { return <ArrowDownRight className="corner-arrow" size={17} /> }

function Title({ eyebrow, title, info }: { eyebrow: string; title: string; info: string }) {
  return <div className="page-title"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{info}</p></div>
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
  const groups = new Map<string, Run[]>()
  for (const run of runs) {
    const group = groups.get(run.materialId) ?? []
    group.push(run)
    groups.set(run.materialId, group)
  }
  return <div className="surface run-list">{[...groups.values()].slice(0, recent ? 3 : undefined).map(group => {
    const latest = group[0]
    const marked = latest.attempts.filter(item => item.state === 'graded').length
    return <article className="exam-group" key={latest.materialId}>
      <div className="exam-actions"><button className="run-line" onClick={() => onOpen(latest.id)}>
        <span className="paper-icon reading"><ClipboardCheck size={19} /></span>
        <span className="run-name"><strong>{latest.sent ? latest.sent.title : 'B2 First ' + reference(latest) + ' · ' + (latest.source === 'demo' ? 'Demo' : 'AI')}</strong>
          <small>{latest.sent ? 'From ' + latest.sent.teacher + (latest.sent.dueAt ? ' · due ' + latest.sent.dueAt + ' · ' : ' · ') : ''}{date(latest.createdAt)} · Attempt {group.length} · {marked}/4 papers marked</small></span>
        <span className="pill">{runState(latest)}</span><ChevronRight size={19} />
      </button>
      {onDelete && <button className="icon-button danger" title="Delete exam" aria-label={'Delete exam ' + reference(latest)} onClick={() => onDelete(latest)}><Trash2 size={17}/></button>}
      </div>
      {group.length > 1 && <details className="earlier"><summary>Earlier attempts ({group.length - 1})</summary>
        {group.slice(1).map((run, index) => <button className="run-line" key={run.id} onClick={() => onOpen(run.id)}>
          Attempt {group.length - index - 1} · {date(run.createdAt)} · {runState(run)} <ChevronRight size={16}/></button>)}
      </details>}
    </article>
  })}</div>
}

const tasks: Record<Paper, string[]> = {
  reading: ['Choose the missing word from four options.', 'Fill each gap with one word.', 'Change a word to fit the sentence.',
    'Rewrite each sentence using the key word.', 'Read a passage and choose the best answer.', 'Put the missing sentences back into a text.', 'Match each statement to a section of the text.'],
  writing: ['Use the notes to write an essay.', 'Choose one of three tasks and write your response.'],
  listening: ['Answer a question about each short recording.', 'Listen to a talk and fill in the missing words.',
    'Match five speakers to their statements.', 'Listen to an interview and choose the best answers.'],
  speaking: ['Answer questions about yourself.', 'Compare two photos and respond to your partner.', 'Discuss ideas with a partner and reach a decision.', 'Explain your views in a longer discussion.'],
}

type PracticeProps = {
  paper: Paper; runs: Run[]; onOpen: (run: Run) => void; onNew: (scope: Scope, title: string) => void
}

function PracticeLibrary({ paper, runs, onOpen, onNew }: PracticeProps) {
  const [filter, setFilter] = useState('all')
  const [expanded, setExpanded] = useState(false)
  const sessions = runs.filter(run => run.scope.paper === paper)
  const filtered = sessions.filter(run => filter === 'all' || (run.scope.part ?? 0) === Number(filter))
  const recent = filtered.sort((a, b) => Number(runState(b) === 'In progress') - Number(runState(a) === 'In progress'))
  const details = PAPERS[paper]
  const material = new Map(runs.map(run => [run.id, run]))
  const previous = new Set(runs.flatMap(run => run.attempts.flatMap(a => a.previousId ? [a.previousId] : [])))
  return <div className="practice-layout">
    <section className="practice-picker">
      <div className="practice-heading"><h2>Choose an exercise</h2>
        <a href="#my-practice" className="text-button">My practice ({sessions.length}) <ChevronDown size={15}/></a>
      </div>
      <div className="part-list surface">{details.parts.map((title, index) => {
        const part = index + 1
        const count = COUNTS[paper]?.[index]
        return <button key={title} aria-label={'Part ' + part + ' · ' + title} className="part-group part-row" aria-haspopup="dialog"
          onClick={() => onNew({ mode: 'exercise', paper, part }, 'Part ' + part + ' · ' + title)}>
          <span className={'part-number ' + paper}>{part}</span>
          <span className="part-copy"><strong>{title}</strong><small>{tasks[paper][index]}</small></span>
          <span className="part-meta">{count ? count + ' questions' : paper === 'writing' ? '140–190 words' : 'Speaking'} · {timings[paper][index]} min</span>
          <ChevronRight size={18}/></button>
      })}</div>
      <button className="surface part-row whole-paper" aria-haspopup="dialog"
        onClick={() => onNew({ mode: 'paper', paper }, 'Practise ' + details.label)}>
        <span className={'part-number ' + paper}><PaperIcon paper={paper} size={18}/></span>
        <span className="part-copy"><strong>Practise whole paper</strong><small>Work through all {details.parts.length} parts together.</small></span>
        <span className="part-meta">{details.minutes} min</span><ChevronRight size={18}/>
      </button>
    </section>
    <section className="practice-history" id="my-practice" tabIndex={-1}>
      <div className="practice-heading"><h2>My practice</h2>
        {sessions.length > 0 && <select aria-label="Filter practice by part" value={filter} onChange={e => { setFilter(e.target.value); setExpanded(false) }}>
          <option value="all">All parts</option><option value="0">Whole paper</option>
          {details.parts.map((title, i) => <option key={title} value={i + 1}>Part {i + 1}</option>)}
        </select>}
      </div>
      <div className="surface practice-sessions">
        {!recent.length && <div className="empty"><History size={25}/><strong>No {details.short} practice here yet</strong>
          <p>Choose an exercise to start. Your saved answers and feedback will appear here.</p></div>}
        {recent.slice(0, expanded ? undefined : 5).map(run => {
          const state = runState(run)
          const attempt = run.attempts[0]
          const action = state === 'In progress' ? 'Resume' : state === 'Marked' ? 'View feedback' : state === 'Ready' ? 'Open' : state
          const part = run.scope.part
          const fromExam = material.get(run.materialId)?.scope.mode === 'exam'
          return <button key={run.id} className="session-row" onClick={() => onOpen(run)}>
            <strong>{part ? 'Part ' + part + ' · ' + details.parts[part - 1] : attempt && previous.has(attempt.id) ? 'Previous exam report' : 'Whole paper'}</strong>
            <small>{fromExam ? 'Exam ' : 'Practice '}{reference(run)} · {run.source === 'demo' ? 'Demo' : 'AI'} · {new Date(run.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small>
            <span className="session-action"><span className="text-button">{action} <ArrowRight size={15}/></span>
              {attempt && <small>{formatTime(attempt.elapsed)} elapsed</small>}</span>
          </button>
        })}
        {recent.length > 5 && <button className="text-button more-sessions" onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'Show all ' + recent.length + ' sessions'}</button>}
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
  const { run } = value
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
    const minutes = part ? timings[paper][part - 1] : PAPERS[paper].minutes
    const attempt = run.attempts[0]
    return <>
      {value.skills.length > 0 && <ScoreStrip skills={value.skills} overall={value.overall} grade={value.grade} />}
      <section className="surface practice-start">
        <span className={'paper-icon ' + paper}><PaperIcon paper={paper}/></span>
        <div><h2>{attempt ? runState(run) : part ? 'Ready to practise' : ready + ' of ' + total + ' parts ready'}</h2>
          <p>{part ? tasks[paper][part - 1] : PAPERS[paper].parts.join(' · ')}</p>
          {attempt ? <span className="elapsed">{formatTime(attempt.elapsed)} elapsed</span> :
            <label className="check-label"><input type="checkbox" checked={timed} onChange={event => setTimed(event.target.checked)} />
              Set a time limit ({minutes} min)</label>}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => onStart(paper, timed)}>
          {attempt?.state === 'graded' ? 'View feedback' : attempt?.state === 'submitted' || attempt?.state === 'grading' ? 'View marking' : attempt ? 'Continue' : 'Start'}<ArrowRight size={16}/>
        </button>
      </section>
      {attempt && <button className="btn btn-outline" disabled={busy} onClick={onReuse}><RotateCcw size={17}/> Retake with saved material</button>}
    </>
  }
  return <>
    {value.skills.length > 0 && <ScoreStrip skills={value.skills} overall={value.overall} grade={value.grade} />}
    <div className="surface run-summary"><div className="summary-title"><div><h2>{run.scope.mode === 'exam' ? 'Exam material' : 'Preparing your practice'}</h2><p>{ready} of {total} parts ready</p></div>{generating ? <span className="pill"><Spin /> Generating</span> : failure ? <span className="pill danger">Needs attention</span> : <span className="pill">{run.source === 'demo' ? 'Free demo' : 'AI generated'}</span>}</div><progress value={ready} max={total} aria-label="Parts ready" />
      {run.attempts.length > 0 && <p className="elapsed">Total time · {formatTime(run.attempts.reduce((sum, item) => sum + item.elapsed, 0))}</p>}
    </div>
    <div className="run-paper-list">{PAPER_IDS.filter(paper => run.units.some(item => item.paper === paper)).map(paper => {
      const units = run.units.filter(item => item.paper === paper)
      const available = units.every(item => item.state === 'ready')
      const attempt = run.attempts.find(item => item.paper === paper)
      const canReset = available && run.scope.mode === 'exam' && attempt?.state === 'graded'
      return <section className="surface run-paper" key={paper}>
        <div className="run-paper-heading"><span className={'paper-icon ' + paper}><PaperIcon paper={paper} /></span><div><h2>{PAPERS[paper].label}</h2><p>{units.length} {units.length === 1 ? 'part' : 'parts'}{run.scope.mode === 'exam' ? ' · ' + PAPERS[paper].minutes + ' min' : ''}{attempt && ' · ' + formatTime(attempt.elapsed) + ' elapsed'}</p></div>
          <button className="btn btn-outline" disabled={!available || busy} onClick={() => onStart(paper, timed)}>{attempt?.state === 'graded' ? 'View feedback' : attempt?.state === 'submitted' || attempt?.state === 'grading' ? 'View marking' : attempt ? 'Continue' : 'Start'}<ArrowRight size={16} /></button></div>
        <ul className="unit-status">{units.map(item => <li key={item.part}>
          <span className={'unit-state ' + item.state}>{item.state === 'ready' ? <Check size={15} /> : item.state === 'generating' ? <Spin /> : <span />}</span>
          <span>Part {item.part} · {PAPERS[paper].parts[item.part - 1]}{item.error && <small className="error-text">{item.error}</small>}</span>
          {item.state === 'error'
            ? <button className="text-button" disabled={retrying.includes(paper + item.part)} onClick={() => void retry(paper, item.part)}
                aria-label={'Retry ' + PAPERS[paper].short + ' Part ' + item.part}><RotateCcw size={15}/> Retry</button>
            : canReset
            ? <button className="text-button" disabled={busy} onClick={() => onReset(attempt.id, paper, item.part)}
                aria-label={'Reset ' + PAPERS[paper].short + ' Part ' + item.part}><RotateCcw size={15}/> Reset part</button>
            : attempt?.restartPart && attempt.state === 'active'
            ? <small>{attempt.restartPart === item.part ? 'In progress' : 'Saved'}</small>
            : <small>{waitingForTopic(run, item) ? 'Waiting for Part 3' : ({ queued: 'Queued', generating: 'Generating', ready: 'Ready' })[item.state]}</small>}
        </li>)}</ul>
        {(canReset || attempt?.previousId) && <div className="inline-actions reset-actions">
          {canReset && <button className="text-button" disabled={busy} onClick={() => onReset(attempt.id, paper)}
            aria-label={'Reset entire ' + PAPERS[paper].short + ' paper'}><RotateCcw size={16}/> Reset entire paper</button>}
          {attempt?.previousId && <button className="text-button" onClick={() => onPrevious(attempt.previousId!)}><History size={16}/> Previous report</button>}
        </div>}
      </section>
    })}</div>
    {ready === total && run.attempts.length > 0 && <button className="btn btn-outline" disabled={busy} onClick={onReuse}><RotateCcw size={17} /> Retake with saved material</button>}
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

function GenerationDialog({ runs, onReuse, onSettings, value, busy, onClose, onCreate, status, teacher = false }: {
  runs: Run[]; onReuse: (id: string, scope: Scope) => Promise<void>
  onSettings?: () => void; value: { scope: Scope; title: string }; busy: boolean; onClose: () => void; onCreate: (source: Source, scope: Scope, level?: string) => Promise<void>; status?: Status; teacher?: boolean }) {
  const [estimate, setEstimate] = useState<number>()
  const [error, setError] = useState('')
  const [level, setLevel] = useState('b2')
  const { scope } = value
  const practice = scope.mode === 'exercise' || scope.mode === 'paper'
  const sources = practice ? runs.filter(run => {
    if (run.id !== run.materialId) return false
    const generatedExercise = scope.mode === 'exercise' && run.source === 'ai' &&
      run.scope.paper === scope.paper && run.scope.part === scope.part
    if (run.scope.mode !== 'exam' && !generatedExercise) return false
    const units = run.units.filter(u => u.paper === scope.paper && (!scope.part || u.part === scope.part))
    return units.length === (scope.part ? 1 : PAPERS[scope.paper!].parts.length) && units.every(u => u.state === 'ready')
  }).sort((a, b) => Number(b.scope.mode === 'exam') - Number(a.scope.mode === 'exam')) : []
  const showEstimate = Boolean(onSettings)
  useEffect(() => {
    if (showEstimate) void api<{ generation: number }>('estimate', 'POST', scope).then(data => setEstimate(data.generation)).catch(e => setError(message(e)))
  }, [scope, showEstimate])
  async function select(source: Source) {
    setError('')
    try { await onCreate(source, scope, teacher ? level : undefined) } catch (e) { setError(message(e)) }
  }
  return <dialog className="surface modal exam-dialog" aria-labelledby="modal-title" ref={element => { if (element && !element.open) element.showModal() }}
    onCancel={e => { if (busy) e.preventDefault() }} onClose={onClose} onClick={event => {
      if (event.target === event.currentTarget && !busy) {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }
    }}>
    {scope.paper ? <span className={'paper-icon ' + scope.paper}><PaperIcon paper={scope.paper}/></span> : <span className="paper-icon reading"><Sparkles size={24} /></span>}<h2 id="modal-title">{value.title}</h2>
    <p>{practice ? 'Choose your material. You can set a timer before you start.' : scope.mode === 'exam' ? 'Create all four papers of a ' + levelLabel(teacher ? level : undefined) + ' mock exam.' : 'Create material for the selected practice session.'}</p>
    {error && <Notice error>{error}</Notice>}
    {teacher && <label className="level-choice">Exam level<select value={level} onChange={event => setLevel(event.target.value)} disabled={busy}>
      <option value="b1">B1 Preliminary</option><option value="b2">B2 First</option><option value="c1">C1 Advanced</option>
    </select></label>}
    <div className="modal-choices">
      <button type="button" className="option-toggle" disabled={busy || !status?.ai} onClick={() => void select('ai')}><Sparkles size={19} /><span><strong>{onSettings ? 'Generate with OpenAI' : 'Create new material with AI'}</strong><small>{!onSettings ? (status?.ai ? 'New questions and audio, made for you.' : 'Not available for your account right now. You can use the demo material.')
  : status?.ai ? showEstimate ? 'Estimated generation cost ' + (estimate !== undefined ? eur(estimate) : 'calculating…') + (status.models?.synthesis === localModel ? '. Local voices are free and can take several minutes to generate.' : '.') + ' Speaking and marking may incur additional API charges.' : 'Generate new practice material.' : 'Add an API key in Settings to use this option.'}</small></span>{busy ? <Spin /> : <ChevronRight size={17} />}</button>
      <button type="button" className="option-toggle" disabled={busy} onClick={() => void select('demo')} autoFocus><Play size={19} /><span><strong>Use demo material</strong><small>Ready to practise · €0</small></span><ChevronRight size={17} /></button>
    </div>
    {practice && <section className="practice-sources">
      <h3>Use saved material</h3>
      <p>{sources.length ? 'Start a separate practice session. Your original answers and scores stay unchanged.' : scope.part ? 'Saved exams and AI exercises for this part will appear here when ready.' : 'Saved exams will appear here when the selected material is ready.'}</p>
      <div className="source-list">{sources.map(source => <button className="run-line" type="button" key={source.id} disabled={busy}
        onClick={() => { setError(''); void onReuse(source.id, scope).catch(e => setError(message(e))) }}>
        <span className="run-name"><strong>From {source.scope.mode === 'exam' ? 'exam' : 'exercise'} {reference(source)}</strong>
          <small>{source.source === 'demo' ? 'Demo' : 'AI'} · {date(source.createdAt)}</small></span><ArrowRight size={17}/>
      </button>)}</div>
    </section>}
    {!status?.ai && onSettings && <button className="btn btn-outline key-link" onClick={onSettings} disabled={busy}>Add API key</button>}<button className="text-button" onClick={onClose} disabled={busy}>Cancel</button>
  </dialog>
}
