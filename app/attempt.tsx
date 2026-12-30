'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, CircleAlert, Clock3, Flag, LoaderCircle, Timer, Send, Sparkles } from 'lucide-react'
import { answerText, elapsedSeconds, formatTime, taskKey, wordCount, type Attempt, type PublicUnit } from '../lib/exam'
import { inlineKinds, levelOf, partSpec, strategyTips, typedGapKinds, workedExampleKinds, type Level, type ObjectiveKind } from '../lib/levels'
import { playKey, trackFor } from '../lib/listening'
import { api, message } from './client'
import ListeningPlayer from './listening-player'
import SpeakingPanel from './speaking-panel'
import { useStudentText } from './student-language'

type Props = { attempt: Attempt; aiAvailable: boolean; managed?: boolean; onUpdate: (attempt: Attempt) => void }
type Draft = { answers: Record<string, string>; marked: string[] }

export default function AttemptView({ attempt, aiAvailable, managed = false, onUpdate }: Props) {
  const { t } = useStudentText()
  const [answers, setAnswers] = useState(attempt.answers)
  const [marked, setMarked] = useState(attempt.marked)
  const [part, setPart] = useState(attempt.units[0].part)
  const [question, setQuestion] = useState(0)
  const [plays, setPlays] = useState(attempt.plays)
  const [clock] = useState(() => {
    const initial = attempt.serverNow ?? Date.now()
    const offset = initial - Date.now()
    const origin = performance.now()
    return () => Math.max(Date.now() + offset, initial + performance.now() - origin)
  })
  const [now, setNow] = useState(clock)
  const [owner, setOwner] = useState(false)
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
  const left = attempt.endsAt == null ? null : Math.ceil((attempt.endsAt - now) / 1000)
  const clip = current && trackFor(unit, current.number)
  const track = clip && playKey(part, clip.id)
  const strict = attempt.mode === 'exam'
  const demoFeedback = attempt.source === 'demo' && (attempt.paper === 'writing' || attempt.paper === 'speaking')
  const introducing = attempt.paper === 'listening' && !!clip?.media && !introduced.has(part)

  useEffect(() => {
    const tick = () => setNow(clock())
    const interval = setInterval(tick, 250)
    window.addEventListener('focus', tick)
    window.addEventListener('pageshow', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', tick)
      window.removeEventListener('pageshow', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [clock])

  // Saving replaces the whole answer set, so two tabs on one attempt would overwrite each other.
  // The first tab holds a lock and edits; any other tab becomes read-only instead of silently losing work.
  const [duplicate, setDuplicate] = useState(false)
  const duplicateRef = useRef(false)
  useEffect(() => {
    if (!navigator.locks) { setOwner(true); return }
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
        if (!cancelled) setOwner(true)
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
      .catch(e => { if (!busy.current) setSaveError(message(e)) })
      .finally(() => setSaving(false))
    return pending.current
  }, [attempt.id])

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
    if (!owner || busy.current || duplicateRef.current) return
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

  async function submit(aiMarking = false) {
    if (busy.current || duplicateRef.current) return
    busy.current = true
    setSubmitting(true); setError('')
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    try {
      await beforeSubmit.current?.()
      const result = await api<Attempt>('attempts/' + attempt.id + '/submit', 'POST',
        { ...draft.current, aiMarking }, AbortSignal.timeout(15000))
      onUpdate(result)
    } catch (e) {
      setError(message(e))
      busy.current = false
      setSubmitting(false)
    }
  }

  const answered = attempt.units.flatMap(item => item.questions.map(quest => taskKey(item.paper, item.part, quest.id)))
  const inputKey = current ? taskKey(unit.paper, unit.part, current.id) : ''
  function jumpTo(kind: 'blank' | 'flag') {
    for (const section of attempt.units) {
      const index = section.questions.findIndex(question => {
        const key = taskKey(section.paper, section.part, question.id)
        return kind === 'blank' ? !answers[key]?.trim() : marked.includes(key)
      })
      if (index >= 0) {
        choosePart(section.part)
        select(index)
        document.querySelector('.question-panel')?.scrollIntoView({ block: 'nearest' })
        break
      }
    }
  }
  const filled = answered.filter(key => answers[key]?.trim()).length
  // Writing has no numbered questions, so count the parts whose chosen task is still empty.
  const emptyWriting = attempt.paper !== 'writing' ? 0 : attempt.units.filter(item => {
    const chosen = item.writing.find(task => task.id === answers[taskKey('writing', item.part, 'selected')]) ?? item.writing[0]
    return !chosen || !answers[taskKey('writing', item.part, chosen.id)]?.trim()
  }).length
  const paper = levelOf(attempt.level).papers[attempt.paper]
  const spec = partSpec(attempt.level, unit.paper, unit.part)
  const kind = spec?.kind
  const inlineGap = kind && inlineKinds.includes(kind)
  const distinct = spec?.distinct
  const distinctBlock = typeof distinct === 'number' ? distinct : unit.questions.length

  return <section className="attempt-view">
    <header className="attempt-header"><div><div className="eyebrow">{t(strict ? 'FULL EXAM' : 'PRACTICE')} #{attempt.examReference} {attempt.restartPart && '· ' + t('RETAKING PART {n}', { n: attempt.restartPart })} {attempt.source === 'demo' ? '· DEMO' : ''}</div><h1>{t(paper.label)}</h1></div>
      <div className="attempt-controls"><div className="clocks">
        <span className="elapsed" role="timer" aria-label={t('Elapsed time')}><Timer size={16}/>{t('Elapsed {time}', { time: formatTime(elapsedSeconds(attempt.startedAt, null, now)) })}</span>
        {left !== null && <span className={'time-badge ' + (left <= 300 ? 'time-danger' : '')} role="timer" aria-label={t(left < 0 ? 'Overtime' : 'Time remaining')}>
          <Clock3 size={17} />{left < 0 ? '-' + formatTime(-left) : t('{time} left', { time: formatTime(left) })}
        </span>}</div>
      <button className="btn btn-primary" onClick={() => setConfirm(true)} disabled={!owner || submitting || introducing || duplicate}><Send size={16} />{' '}{t("Submit")}</button></div></header>
    {left !== null && left <= 300 && <p className="time-warning" role="status">{t(left <= 0
      ? 'The suggested time is up. Keep working and submit when you’re ready.'
      : left <= 60 ? 'Last minute of the suggested time.' : 'Five minutes or less remaining.')}</p>}
    {duplicate && <div className="notice notice-error" role="alert">{t("This attempt is open in another tab or window, so it cannot be edited here. Your answers there are safe. Close this tab and use the other one.")}</div>}
    {(error || saveError) && <div className="notice notice-error" role="alert">{error ? t(error) : t('Your latest answers were not saved: {error}', { error: t(saveError) })}</div>}
    <div inert={!owner || submitting}>
    {attempt.paper !== 'speaking' && <nav className="exam-tabs" aria-label={t("Paper sections")}>
      {attempt.units.map(item => <button key={item.part} disabled={introducing} onClick={() => choosePart(item.part)} aria-current={item.part === unit.part ? 'step' : undefined}>{t('Part {n}', { n: item.part })}</button>)}
      <span className="draft-note">{saving ? <LoaderCircle size={14} className="spin" /> : saveError ? <CircleAlert size={14} /> : <Check size={14} />}{t(saving ? 'Saving' : saveError ? 'Not saved' : 'Saved')}</span>
    </nav>}
    {current && <section className="surface paper-instructions">
      <strong>{t('Questions {first}–{last}', { first: unit.questions[0].number, last: unit.questions.at(-1)!.number })}</strong>
      <p lang="en">{unit.instructions}</p>
      {kind && workedExampleKinds.includes(kind) && <WorkedExample kind={kind}/>}
    </section>}
    {attempt.paper === 'listening' && current && (clip?.media && track
      ? <ListeningPlayer practice={!strict} key={'track-' + track} attemptId={attempt.id} unit={unit} question={current.number} clipId={clip.id}
          level={attempt.level} src={clip.media.url} used={plays[track] ?? 0} introducing={introducing} finishIntro={finishIntro}
          onCount={count => setPlays(previous => ({ ...previous, [track]: count }))} />
      : <div className="notice notice-error">{t("Recording unavailable.")}</div>)}
    {attempt.paper === 'speaking' ? <SpeakingPanel attempt={attempt} managed={managed} beforeSubmit={beforeSubmit} />
      : attempt.paper === 'writing' ? <Writing unit={unit} level={attempt.level} answers={answers} onChange={changeAnswer} practice={!strict} />
      : current && <div inert={introducing} className={'exam-layout ' + (!unit.passages.length ? 'no-passage' : '')}>
        {unit.passages.length > 0 && <article className="surface passage">
          <div className="passage-heading"><BookOpen size={18} /><span>{t('Text for part {n}', { n: unit.part })}</span></div>
          {unit.passages.map((passage, index) => <div key={index} lang="en" className="passage-body">
            <h2>{passage.label}</h2>
            {passage.text.split(/\n\s*\n/).map((paragraph, p) => <p key={p}>{paragraph.split(/(\{\{\d+\}\})/g).map((chunk, index) => {
              const gap = chunk.match(/^\{\{(\d+)\}\}$/)
              if (!gap || !inlineGap) return chunk
              const offset = unit.questions.findIndex(question => question.number === Number(gap[1]))
              const item = unit.questions[offset]
              const id = item?.id
              const value = id ? answers[taskKey(unit.paper, unit.part, id)] : ''
              if (id && kind && typedGapKinds.includes(kind)) {
                const stem = unit.questions[offset].stem
                return <label key={index} className="inline-gap"><b>({gap[1]})</b>
                  <input aria-label={t('Gap {n}', { n: gap[1] })} spellCheck={false} autoComplete="off" maxLength={60}
                    value={value ?? ''} onFocus={() => select(offset)}
                    onChange={event => changeAnswer(taskKey(unit.paper, unit.part, id), event.target.value)}/>
                  {stem && <strong>{stem.toUpperCase()}</strong>}
                </label>
              }
              const selected = value && answerText(item, value)
              return <button type="button" className={'gap' + (offset === question ? ' focus' : '') + (selected ? ' filled' : '')} key={index}
                onClick={() => offset >= 0 && select(offset)} aria-label={t('Gap {n}', { n: gap[1] })} aria-description={selected || undefined}
                title={t('Gap {n}', { n: gap[1] })}>{selected || '(' + gap[1] + ') ………'}</button>
            })}</p>)}
          </div>)}
        </article>}
        <section className="surface question-panel"><div className="passage-heading">
          <span>{t('Part {n}', { n: unit.part })} · {t(unit.title)}</span><button className={'icon-button flag ' + (marked.includes(inputKey) ? 'flagged' : '')} onClick={() => flag(inputKey)} aria-label={t('Flag for review')} aria-pressed={marked.includes(inputKey)}><Flag size={19} /></button>
        </div>
          <div className="question-main"><div className="question-number">{t('Question {n}', { n: current.number })}</div>
            {/* Saved matching exams hold the statement in stem and only "Questions 43–52" in prompt. */}
            {(() => {
              const heading = /^\s*questions?\s+\d+\s*(?:[–-]\s*\d+\s*)?\.?\s*$/i.test(current.prompt) && Boolean(current.stem)
              const text = heading ? current.stem! : current.prompt
              return <>
                <h2 lang="en">{text.split('\n').map((line, index) => <span className="question-line" key={index}>{line.replace(/\{\{\d+\}\}/g, '________')}</span>)}</h2>
                {current.stem && !heading && <div className="key-word" lang="en">{current.stem}</div>}
              </>
            })()}
            {current.options.length > 0 ? <div className="choices" lang="en" role="group" aria-label={t('Options for question {n}', { n: current.number })}>
              {current.options.map(option => {
                const used = Boolean(distinct) && unit.questions.some((item, index) => item.id !== current.id &&
                  Math.floor(index / distinctBlock) === Math.floor(question / distinctBlock) && answers[taskKey(unit.paper, unit.part, item.id)] === option.id)
                const checked = answers[inputKey] === option.id
                return <button key={option.id} className={'choice ' + (checked ? 'checked' : '')} disabled={used} aria-pressed={checked} onClick={() => changeAnswer(inputKey, checked ? '' : option.id)}>
                  <span>{option.id}</span>{option.text}{checked && <Check size={18} className="choice-check" />}</button>
              })}
            </div> : <label className="question-answer">{t("Your answer")}<input lang="en" autoComplete="off" spellCheck={false} value={answers[inputKey] ?? ''} onChange={event => changeAnswer(inputKey, event.target.value)} placeholder={t("Write your answer")} /></label>}
            {!strict && <div className="hint"><button className="text-button" onClick={() => setHint(!hint)} aria-expanded={hint}><Sparkles size={16} />{t(hint ? 'Hide tip' : 'Show strategy tip')}</button>{hint && <p>{t(strategyTips[kind as ObjectiveKind] ?? '')}</p>}</div>}
          </div>
          <div className="question-actions"><button className="btn btn-outline" onClick={() => question > 0 ? select(question - 1) : selectPreviousPart()} disabled={question === 0 && part === attempt.units[0].part}><ChevronLeft size={17} />{t("Previous")}</button>
            <button className="btn btn-outline" disabled={question >= unit.questions.length - 1 && part === attempt.units.at(-1)?.part}
              onClick={() => question < unit.questions.length - 1 ? select(question + 1) : choosePart(part + 1)}>{t("Next")}{' '}<ChevronRight size={17} /></button></div>
        </section>
      </div>}
    {unit.questions.length > 0 && <div className="question-shortcuts" inert={introducing}>
      <progress value={filled} max={answered.length} aria-label={t('Questions')}/>
      <button className="text-button" disabled={filled === answered.length} onClick={() => jumpTo('blank')}>{t('Unanswered')} · {answered.length - filled}</button>
      <button className="text-button" disabled={!marked.length} onClick={() => jumpTo('flag')}><Flag size={14}/>{t('Flagged')} · {marked.length}</button>
    </div>}
    {unit.questions.length > 0 && <div inert={introducing} className="surface question-tray"><div><strong>{t('Questions')}</strong><small>{t('{answered} of {total} answered', { answered: filled, total: answered.length })}</small></div>
      <div className="question-index">{unit.questions.map((item, index) => { const key = taskKey(unit.paper, unit.part, item.id); return <button key={item.id} className={(index === question ? 'active ' : '') + (answers[key]?.trim() ? 'done ' : '') + (marked.includes(key) ? 'flagged' : '')} aria-current={index === question ? 'step' : undefined} onClick={() => select(index)}>{item.number}{marked.includes(key) && <span />}</button> })}</div></div>}
    </div>
    {confirm && <dialog className="surface modal exam-dialog" aria-labelledby="submit-title"
      ref={element => { if (element && !element.open) element.showModal() }}
      onCancel={() => setConfirm(false)}>
      <h2 id="submit-title">{t('Submit {paper}?', { paper: t(paper.short) })}</h2>
      {attempt.sendsToTeacher ? <p>{t(attempt.paper === 'speaking' ? 'Your recordings will go to your teacher, who will mark them.' : 'Your writing will go to your teacher, who will mark it.')} {t('You will get a message when it is done. Until then you will see example feedback.')}</p>
        : demoFeedback ? <p>{t('Submit now saves your work with free sample feedback.')} {aiAvailable
        ? (managed ? t('Mark with AI gives you personal feedback on your {paper}.', { paper: t(attempt.paper === 'speaking' ? 'Speaking' : 'Writing').toLowerCase() })
          : 'Mark with AI sends your ' + (attempt.paper === 'speaking' ? 'recordings and transcript' : 'writing') + ' to OpenAI for personal feedback. API charges apply.')
        : t(managed ? 'Personal AI feedback is not available for your account right now. You can still submit and review this attempt.' : 'AI marking is currently unavailable. You can still submit and review this attempt.')}</p>
        : <p>{emptyWriting > 0 ? (emptyWriting === attempt.units.length ? t('You have not written anything yet. An empty answer scores 0.') : t('You have not written anything for {n} of {total} tasks. An empty answer scores 0.', { n: emptyWriting, total: attempt.units.length })) + ' ' + t('You can go back or submit now.')
          : answered.length > 0 && filled < answered.length ? t('You have {n} unanswered questions. You can go back or submit now.', { n: answered.length - filled }) : t('Your answers will be saved and marked.')}</p>}
      <div className="inline-actions"><button className="btn btn-outline" disabled={submitting} onClick={() => setConfirm(false)}><ArrowLeft size={17} /> {t('Go back')}</button>
        <button className={'btn ' + (demoFeedback && aiAvailable ? 'btn-outline' : 'btn-primary')} disabled={submitting} onClick={() => { setConfirm(false); void submit() }}>{submitting ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}{' '}{t("Submit now")}</button>
        {demoFeedback && aiAvailable && <button className="btn btn-primary" disabled={submitting} onClick={() => { setConfirm(false); void submit(true) }}><Sparkles size={17} />{t("Mark with AI")}</button>}
      </div>
    </dialog>}
  </section>
}

function WorkedExample({ kind }: { kind: string }) {
  const { t } = useStudentText()
  const examples = {
    'mc-cloze': <>We decided to (0) … a break. <span>A do · <b>B take</b> · C put · D set</span></>,
    'open-cloze': <>I have lived here (0) … 2020. <b>SINCE</b></>,
    'word-formation': <>The view was (0) … . <span>IMPRESS → <b>IMPRESSIVE</b></span></>,
    transformation: <>The train was cheaper than the bus. <b>AS</b><br/>The train was (0) <b>not as expensive as</b> the bus.</>,
  }
  return <div className="worked-example"><strong>{t('Example')}</strong><span lang="en">{examples[kind as keyof typeof examples]}</span></div>
}

function Writing({ unit, level, answers, onChange, practice }: { unit: PublicUnit; level: Level; answers: Record<string, string>; onChange: (key: string, value: string) => void; practice: boolean }) {
  const { t } = useStudentText()
  const selectKey = taskKey('writing', unit.part, 'selected')
  const task = unit.writing.find(item => item.id === answers[selectKey]) ?? unit.writing[0]
  if (!task) return null
  const key = taskKey('writing', unit.part, task.id)
  const value = answers[key] ?? ''
  const words = wordCount(value)
  const [min, max] = levelOf(level).writingWords
  const b2Essay = level === 'b2' && unit.part === 1
  return <div className="exam-layout writing-layout">
    <article className="surface passage"><div className="passage-heading"><FileIcon /> {t('Part {n}', { n: unit.part })} · {t(unit.title)}</div>
      <p className="question-instructions" lang="en">{unit.instructions}</p>
      {unit.writing.length > 1 && <div className="writing-choices" aria-label={t('Writing tasks')}>{unit.writing.map(item => <button key={item.id} className={item.id === task.id ? 'on' : ''} onClick={() => onChange(selectKey, item.id)} aria-pressed={item.id === task.id}>{t(item.genre)}</button>)}</div>}
      <div className="passage-body writing-task" lang="en"><h2>{unit.part === 1 ? 1 : unit.writing.indexOf(task) + 2}. {task.title}</h2><p>{task.prompt}</p>
      {b2Essay && <><h3>{t("Notes")}</h3><span>Write about all three points and give reasons for your opinion.</span></>}
      <ol className="writing-points">{task.points.map((point, index) => <li key={index}>{b2Essay && index === 2 ? '………………… (your own idea)' : point}</li>)}</ol></div>
      {practice && <p className="question-instructions">{t("Think about your reader and plan an example for each point.")}</p>}
    </article>
    <div className="surface writing-editor"><div className="passage-heading"><span>{t('Your {genre}', { genre: t(task.genre).toLowerCase() })}</span><span className={'pill ' + (words >= min && words <= max ? 'words-ok' : '')}>{t('{n} words', { n: words })} · {min}–{max}</span></div>
      <textarea lang="en" spellCheck={false} aria-label={t("Write your answer")} placeholder={t("Write your answer here…")} value={value}
        maxLength={8000} onChange={event => { if (answers[selectKey] !== task.id) onChange(selectKey, task.id); onChange(key, event.target.value) }} /></div>
  </div>
}
function FileIcon() { return <BookOpen size={17} /> }
