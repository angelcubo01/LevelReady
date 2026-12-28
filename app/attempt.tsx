'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, CircleAlert, Clock3, Flag, LoaderCircle, Timer, Send, Sparkles } from 'lucide-react'
import { PAPERS, answerText, elapsedSeconds, formatTime, taskKey, wordCount, type Attempt, type PublicUnit } from '../lib/exam'
import { playKey, trackFor } from '../lib/listening'
import { api, message } from './client'
import ListeningPlayer from './listening-player'
import SpeakingPanel from './speaking-panel'

type Props = { attempt: Attempt; aiAvailable: boolean; managed?: boolean; onUpdate: (attempt: Attempt) => void }
type Draft = { answers: Record<string, string>; marked: string[] }

export default function AttemptView({ attempt, aiAvailable, managed = false, onUpdate }: Props) {
  const [answers, setAnswers] = useState(attempt.answers)
  const [marked, setMarked] = useState(attempt.marked)
  const [part, setPart] = useState(attempt.units[0].part)
  const [question, setQuestion] = useState(0)
  const [plays, setPlays] = useState(attempt.plays)
  const [now, setNow] = useState(Date.now())
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [hint, setHint] = useState(false)
  const [introduced, setIntroduced] = useState<Set<number>>(() => new Set())
  const finishIntro = useCallback(() => setIntroduced(current => new Set([...current, part])), [part])
  const beforeSubmit = useRef<(() => Promise<void>) | null>(null)
  const busy = useRef(false)
  const pending = useRef<Promise<unknown>>(Promise.resolve())
  const draft = useRef<Draft>({ answers: attempt.answers, marked: attempt.marked })
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unit = attempt.units.find(item => item.part === part) ?? attempt.units[0]
  const current = unit.questions[question] ?? unit.questions[0]
  const left = attempt.endsAt ? (attempt.endsAt - now) / 1000 : null
  const clip = current && trackFor(unit, current.number)
  const track = clip && playKey(part, clip.id)
  const strict = attempt.mode === 'exam'
  const demoFeedback = attempt.source === 'demo' && (attempt.paper === 'writing' || attempt.paper === 'speaking')
  const introducing = attempt.paper === 'listening' && !!clip?.media && !introduced.has(part)

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 350)
    return () => clearInterval(interval)
  }, [])

  // Saving replaces the whole answer set, so two tabs on one attempt would overwrite each other.
  // The first tab holds a lock and edits; any other tab becomes read-only instead of silently losing work.
  const [duplicate, setDuplicate] = useState(false)
  const duplicateRef = useRef(false)
  useEffect(() => {
    if (!navigator.locks) return
    let cancelled = false
    let release: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const claim = (retry: boolean) => {
      void navigator.locks.request('levelready-attempt-' + attempt.id, { ifAvailable: true }, lock => {
        if (!lock) {
          // A lock released a moment ago (a remount, or a page being replaced) may still look taken.
          if (retry && !cancelled) timer = setTimeout(() => claim(false), 400)
          else if (!cancelled) { duplicateRef.current = true; setDuplicate(true) }
          return
        }
        return new Promise<void>(resolve => { release = resolve; if (cancelled) resolve() })
      })
    }
    claim(true)
    return () => { cancelled = true; clearTimeout(timer); release?.() }
  }, [attempt.id])

  const save = useCallback((data: Draft) => {
    setSaving(true)
    pending.current = pending.current.catch(() => undefined).then(() => api('attempts/' + attempt.id + '/save', 'POST', data))
      .then(() => setSaveError(''))
      .catch(e => { if (!busy.current && (!attempt.endsAt || Date.now() < attempt.endsAt)) setSaveError(message(e)) })
      .finally(() => setSaving(false))
    return pending.current
  }, [attempt.id, attempt.endsAt])

  useEffect(() => {
    function flush() {
      if (!saveTimer.current) return
      clearTimeout(saveTimer.current); saveTimer.current = null
      if (navigator.sendBeacon) navigator.sendBeacon('/api/attempts/' + attempt.id + '/save', new Blob([JSON.stringify(draft.current)], { type: 'application/json' }))
    }
    function visibility() { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', flush)
      if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; void save(draft.current) }
    }
  }, [attempt.id, save])

  function update(data: Draft) {
    if (duplicateRef.current) return
    draft.current = data
    setAnswers(data.answers); setMarked(data.marked)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { saveTimer.current = null; void save(data) }, 260)
  }
  function changeAnswer(key: string, value: string) { update({ ...draft.current, answers: { ...draft.current.answers, [key]: value } }) }
  function choosePart(value: number) { setPart(value); setQuestion(0); setHint(false) }
  function selectPreviousPart() {
    const previous = attempt.units.find(item => item.part === part - 1)
    if (previous) { setPart(previous.part); select(previous.questions.length - 1) }
  }
  function select(index: number) { setQuestion(index); setHint(false) }
  function flag(key: string) {
    const previous = draft.current.marked
    update({ ...draft.current, marked: previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key] })
  }

  const submit = useCallback(async (aiMarking = false) => {
    if (busy.current || duplicateRef.current) return
    busy.current = true
    setSubmitting(true); setError('')
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    try {
      if (!attempt.endsAt || Date.now() < attempt.endsAt) await beforeSubmit.current?.()
      await pending.current.catch(() => undefined)
      const result = await api<Attempt>('attempts/' + attempt.id + '/submit', 'POST', { ...draft.current, aiMarking })
      onUpdate(result)
    } catch (e) {
      setError(message(e))
      busy.current = false
      setSubmitting(false)
    }
  }, [attempt.id, attempt.endsAt, onUpdate])

  // Submit once at zero. A failed attempt leaves the error visible and the Submit button usable;
  // retrying on every clock tick would flood the server and keep clearing the message.
  const expiredSubmitted = useRef(false)
  useEffect(() => {
    if (left !== null && left <= 0 && !expiredSubmitted.current) {
      expiredSubmitted.current = true
      void submit()
    }
  }, [left, submit])
  const answered = attempt.units.flatMap(item => item.questions.map(quest => taskKey(item.paper, item.part, quest.id)))
  const inputKey = current ? taskKey(unit.paper, unit.part, current.id) : ''
  const filled = answered.filter(key => answers[key]?.trim()).length
  // Writing has no numbered questions, so count the parts whose chosen task is still empty.
  const emptyWriting = attempt.paper !== 'writing' ? 0 : attempt.units.filter(item => {
    const chosen = item.writing.find(task => task.id === answers[taskKey('writing', item.part, 'selected')]) ?? item.writing[0]
    return !chosen || !answers[taskKey('writing', item.part, chosen.id)]?.trim()
  }).length
  const inlineGap = unit.paper === 'reading' && [1, 2, 3, 6].includes(unit.part)
  const across = unit.paper === 'reading' && unit.part === 6 || unit.paper === 'listening' && unit.part === 3

  return <section className="attempt-view">
    <header className="attempt-header"><div><div className="eyebrow">{strict ? 'FULL EXAM' : 'PRACTICE'} #{attempt.examReference} {attempt.restartPart && '· RETAKING PART ' + attempt.restartPart} {attempt.source === 'demo' ? '· DEMO' : ''}</div><h1>{PAPERS[attempt.paper].label}</h1></div>
      <div className="attempt-controls"><div className="clocks">
        <span className="elapsed" role="timer" aria-label="Elapsed time"><Timer size={16}/>Elapsed {formatTime(elapsedSeconds(attempt.startedAt, attempt.endsAt, null, now))}</span>
        {left !== null && <span className={'time-badge ' + (left <= 300 ? 'time-danger' : '')} role="timer" aria-label="Time remaining"><Clock3 size={17} />{formatTime(left)} left</span>}</div>
      <button className="btn btn-primary" onClick={() => setConfirm(true)} disabled={submitting || introducing || duplicate}><Send size={16} /> Submit</button></div></header>
    {duplicate && <div className="notice notice-error" role="alert">This attempt is open in another tab or window, so it cannot be edited here. Your answers there are safe. Close this tab and use the other one.</div>}
    {(error || saveError) && <div className="notice notice-error" role="alert">{error || 'Your latest answers were not saved: ' + saveError}</div>}
    {attempt.paper !== 'speaking' && <nav className="exam-tabs" aria-label="Paper sections">
      {attempt.units.map(item => <button key={item.part} disabled={introducing} onClick={() => choosePart(item.part)} aria-current={item.part === unit.part ? 'step' : undefined}>Part {item.part}</button>)}
      <span className="draft-note">{saving ? <LoaderCircle size={14} className="spin" /> : saveError ? <CircleAlert size={14} /> : <Check size={14} />}{saving ? 'Saving' : saveError ? 'Not saved' : 'Saved'}</span>
    </nav>}
    {current && <section className="surface paper-instructions">
      <strong>Questions {unit.questions[0].number}–{unit.questions.at(-1)?.number}</strong>
      <p>{unit.instructions}</p>
      {unit.paper === 'reading' && unit.part <= 4 && <WorkedExample part={part}/>}
    </section>}
    {attempt.paper === 'listening' && current && (clip?.media && track
      ? <ListeningPlayer practice={!strict} key={'track-' + track} attemptId={attempt.id} unit={unit} question={current.number} clipId={clip.id}
          src={clip.media.url} used={plays[track] ?? 0} introducing={introducing} finishIntro={finishIntro}
          onCount={count => setPlays(previous => ({ ...previous, [track]: count }))} />
      : <div className="notice notice-error">Recording unavailable.</div>)}
    {attempt.paper === 'speaking' ? <SpeakingPanel attempt={attempt} managed={managed} beforeSubmit={beforeSubmit} />
      : attempt.paper === 'writing' ? <Writing unit={unit} answers={answers} onChange={changeAnswer} practice={!strict} />
      : current && <div inert={introducing} className={'exam-layout ' + (!unit.passages.length ? 'no-passage' : '')}>
        {unit.passages.length > 0 && <article className="surface passage">
          <div className="passage-heading"><BookOpen size={18} /><span>Text for part {unit.part}</span></div>
          {unit.passages.map((passage, index) => <div key={index} lang="en" className="passage-body">
            <h2>{passage.label}</h2>
            {passage.text.split(/\n\s*\n/).map((paragraph, p) => <p key={p}>{paragraph.split(/(\{\{\d+\}\})/g).map((chunk, index) => {
              const gap = chunk.match(/^\{\{(\d+)\}\}$/)
              if (!gap || !inlineGap) return chunk
              const offset = unit.questions.findIndex(question => question.number === Number(gap[1]))
              const item = unit.questions[offset]
              const id = item?.id
              const value = id ? answers[taskKey(unit.paper, unit.part, id)] : ''
              if (id && (part === 2 || part === 3)) {
                const stem = unit.questions[offset].stem
                return <label key={index} className="inline-gap"><b>({gap[1]})</b>
                  <input aria-label={'Gap ' + gap[1]} spellCheck={false} autoComplete="off" maxLength={60}
                    value={value ?? ''} onFocus={() => select(offset)}
                    onChange={event => changeAnswer(taskKey(unit.paper, unit.part, id), event.target.value)}/>
                  {stem && <strong>{stem.toUpperCase()}</strong>}
                </label>
              }
              const selected = value && answerText(item, value)
              return <button type="button" className={'gap' + (offset === question ? ' focus' : '') + (selected ? ' filled' : '')} key={index}
                onClick={() => offset >= 0 && select(offset)} aria-label={'Gap ' + gap[1]} aria-description={selected || undefined}
                title={'Gap ' + gap[1]}>{selected || '(' + gap[1] + ') ………'}</button>
            })}</p>)}
          </div>)}
        </article>}
        <section className="surface question-panel"><div className="passage-heading">
          <span>Part {unit.part} · {unit.title}</span><button className={'icon-button flag ' + (marked.includes(inputKey) ? 'flagged' : '')} onClick={() => flag(inputKey)} aria-label="Flag for review" aria-pressed={marked.includes(inputKey)}><Flag size={19} /></button>
        </div>
          <div className="question-main"><div className="question-number">Question {current.number}</div>
            <h2 lang="en">{current.prompt.split('\n').map((line, index) => <span className="question-line" key={index}>{line.replace(/\{\{\d+\}\}/g, '________')}</span>)}</h2>
            {current.stem && <div className="key-word" lang="en">{current.stem}</div>}
            {current.options.length > 0 ? <div className="choices" lang="en" role="group" aria-label={'Options for question ' + current.number}>
              {current.options.map(option => {
                const used = across && unit.questions.some(item => item.id !== current.id && answers[taskKey(unit.paper, unit.part, item.id)] === option.id)
                const checked = answers[inputKey] === option.id
                return <button key={option.id} className={'choice ' + (checked ? 'checked' : '')} disabled={used} aria-pressed={checked} onClick={() => changeAnswer(inputKey, checked ? '' : option.id)}>
                  <span>{option.id}</span>{option.text}{checked && <Check size={18} className="choice-check" />}</button>
              })}
            </div> : <label className="question-answer">Your answer<input lang="en" autoComplete="off" spellCheck={false} value={answers[inputKey] ?? ''} onChange={event => changeAnswer(inputKey, event.target.value)} placeholder="Write your answer" /></label>}
            {!strict && <div className="hint"><button className="text-button" onClick={() => setHint(!hint)} aria-expanded={hint}><Sparkles size={16} />{hint ? 'Hide tip' : 'Show strategy tip'}</button>{hint && <p>{strategy(unit)}</p>}</div>}
          </div>
          <div className="question-actions"><button className="btn btn-outline" onClick={() => question > 0 ? select(question - 1) : selectPreviousPart()} disabled={question === 0 && part === attempt.units[0].part}><ChevronLeft size={17} />Previous</button>
            <button className="btn btn-outline" disabled={question >= unit.questions.length - 1 && part === attempt.units.at(-1)?.part}
              onClick={() => question < unit.questions.length - 1 ? select(question + 1) : choosePart(part + 1)}>Next <ChevronRight size={17} /></button></div>
        </section>
      </div>}
    {unit.questions.length > 0 && <div inert={introducing} className="surface question-tray"><div><strong>Questions</strong><small>{filled} of {answered.length} answered</small></div>
      <div className="question-index">{unit.questions.map((item, index) => { const key = taskKey(unit.paper, unit.part, item.id); return <button key={item.id} className={(index === question ? 'active ' : '') + (answers[key]?.trim() ? 'done ' : '') + (marked.includes(key) ? 'flagged' : '')} aria-current={index === question ? 'step' : undefined} onClick={() => select(index)}>{item.number}{marked.includes(key) && <span />}</button> })}</div></div>}
    {confirm && <div className="modal-backdrop" onClick={() => !submitting && setConfirm(false)}><div className="surface modal" role="dialog" aria-modal="true" aria-labelledby="submit-title" onClick={e => e.stopPropagation()}>
      <h2 id="submit-title">Submit {PAPERS[attempt.paper].short}?</h2>
      {attempt.sendsToTeacher ? <p>Your {attempt.paper === 'speaking' ? 'recordings' : 'writing'} will go to your teacher, who will mark {attempt.paper === 'speaking' ? 'them' : 'it'}. You will get a message when it is done. Until then you will see example feedback.</p>
        : demoFeedback ? <p>Submit now saves your work with free sample feedback. {aiAvailable
        ? (managed ? 'Mark with AI gives you personal feedback on your ' + (attempt.paper === 'speaking' ? 'speaking.' : 'writing.')
          : 'Mark with AI sends your ' + (attempt.paper === 'speaking' ? 'recordings and transcript' : 'writing') + ' to OpenAI for personal feedback. API charges apply.')
        : (managed ? 'Personal AI feedback is not available for your account right now. You can still submit and review this attempt.' : 'AI marking is currently unavailable. You can still submit and review this attempt.')}</p>
        : <p>{emptyWriting > 0 ? (emptyWriting === attempt.units.length ? 'You have not written anything yet. An empty answer scores 0.' : 'You have not written anything for ' + emptyWriting + ' of ' + attempt.units.length + ' tasks. An empty answer scores 0.') + ' You can go back or submit now.'
          : answered.length > 0 && filled < answered.length ? 'You have ' + (answered.length - filled) + ' unanswered questions. You can go back or submit now.' : 'Your answers will be saved and marked.'}</p>}
      <div className="inline-actions"><button className="btn btn-outline" disabled={submitting} onClick={() => setConfirm(false)}><ArrowLeft size={17} /> Go back</button>
        <button className={'btn ' + (demoFeedback && aiAvailable ? 'btn-outline' : 'btn-primary')} disabled={submitting} onClick={() => { setConfirm(false); void submit() }}>{submitting ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />} Submit now</button>
        {demoFeedback && aiAvailable && <button className="btn btn-primary" disabled={submitting} onClick={() => { setConfirm(false); void submit(true) }}><Sparkles size={17} />Mark with AI</button>}
      </div>
    </div></div>}
  </section>
}

function WorkedExample({ part }: { part: number }) {
  const examples = [
    <>We decided to (0) … a break. <span>A do · <b>B take</b> · C put · D set</span></>,
    <>I have lived here (0) … 2020. <b>SINCE</b></>,
    <>The view was (0) … . <span>IMPRESS → <b>IMPRESSIVE</b></span></>,
    <>The train was cheaper than the bus. <b>AS</b><br/>The train was (0) <b>not as expensive as</b> the bus.</>,
  ]
  return <div className="worked-example"><strong>Example</strong><span>{examples[part - 1]}</span></div>
}

function strategy(unit: PublicUnit) {
  if (unit.paper === 'listening') return 'Read the options first. Listen for contrasts, paraphrases and the final decision.'
  return [
    'Read both sides of the gap. Which option makes a natural phrase?',
    'Check the role of the missing word. It might be an auxiliary verb, a pronoun or a linking word.',
    'Identify the part of speech, then check the meaning and whether you need a plural.',
    'Keep the meaning and tense of the first sentence. Use the key word unchanged.',
    'Find the relevant idea. Check whose view it is and how it differs from the alternatives.',
    'Look on both sides of the gap for clues in pronouns, verb tenses and the direction of the argument.',
    'Paraphrase the statement first. Several sections may cover the same topic from different angles.',
  ][unit.part - 1]
}

function Writing({ unit, answers, onChange, practice }: { unit: PublicUnit; answers: Record<string, string>; onChange: (key: string, value: string) => void; practice: boolean }) {
  const selectKey = taskKey('writing', unit.part, 'selected')
  const task = unit.writing.find(item => item.id === answers[selectKey]) ?? unit.writing[0]
  if (!task) return null
  const key = taskKey('writing', unit.part, task.id)
  const value = answers[key] ?? ''
  const words = wordCount(value)
  return <div className="exam-layout writing-layout">
    <article className="surface passage"><div className="passage-heading"><FileIcon /> Part {unit.part} · {unit.title}</div>
      <p className="question-instructions" lang="en">{unit.instructions}</p>
      {unit.writing.length > 1 && <div className="writing-choices" aria-label="Writing tasks">{unit.writing.map(item => <button key={item.id} className={item.id === task.id ? 'on' : ''} onClick={() => onChange(selectKey, item.id)} aria-pressed={item.id === task.id}>{item.genre}</button>)}</div>}
      <div className="passage-body writing-task" lang="en"><h2>{unit.part === 1 ? 1 : unit.writing.indexOf(task) + 2}. {task.title}</h2><p>{task.prompt}</p>
      {unit.part === 1 && <><h3>Notes</h3><span>Write about all three points and give reasons for your opinion.</span></>}
      <ol className="writing-points">{task.points.map((point, index) => <li key={index}>{unit.part === 1 && index === 2 ? '………………… (your own idea)' : point}</li>)}</ol></div>
      {practice && <p className="question-instructions">Think about your reader and plan an example for each point.</p>}
    </article>
    <div className="surface writing-editor"><div className="passage-heading"><span>Your {task.genre.toLowerCase()}</span><span className={'pill ' + (words >= 140 && words <= 190 ? 'words-ok' : '')}>{words} words · 140–190</span></div>
      <textarea lang="en" spellCheck={false} aria-label="Write your answer" placeholder="Write your answer here…" value={value}
        maxLength={8000} onChange={event => { if (answers[selectKey] !== task.id) onChange(selectKey, task.id); onChange(key, event.target.value) }} /></div>
  </div>
}
function FileIcon() { return <BookOpen size={17} /> }
