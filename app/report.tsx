'use client'

import { useState } from 'react'
import { ArrowRight, AudioLines, BookOpen, Check, ChevronDown, ClipboardCheck, RotateCcw, Sparkles, Target, Trash2 } from 'lucide-react'
import { elapsedSeconds, formatTime, taskKey, type Attempt, type Feedback, type Scope, type Score } from '../lib/exam'
import { DEFAULT_LEVEL, levelOf, type Level } from '../lib/levels'
import { api, message } from './client'
import { useStudentText } from './student-language'
import { feedbackInLanguage, reportNeedsSpanish } from '../lib/feedback-language'

export function ScoreStrip({ skills, overall, grade, level = DEFAULT_LEVEL }: { skills: Score[]; overall?: number | null; grade?: string | null; level?: Level }) {
  const { t } = useStudentText()
  if (!skills.length) return null
  const floor = '<' + levelOf(level).scalePoints[0]
  return <section className="surface score-strip"><div className="score-head"><span className="eyebrow">{t("ESTIMATED RESULTS")}</span><h2>{t("Cambridge English Scale")}</h2>
    {overall != null && <div className="overall-score"><strong>{overall}</strong><span>{t(grade ?? '')}</span></div>}</div>
    <div className="score-grid">{skills.map(score => <div key={score.skill} className="score-item"><span>{t(score.skill)}</span><strong>{score.scale ?? floor}{score.outside && score.scale !== null ? '*' : ''}</strong><small>{t('{raw}/{max} raw marks', { raw: score.raw, max: score.max })}</small></div>)}</div>
    {skills.some(score => score.outside) && <p className="score-note">{t("* This result falls outside the published practice test reference points.")}</p>}</section>
}

type Props = { attempt: Attempt; aiAvailable: boolean; managed?: boolean; canSendToTeacher?: boolean; onReset: (part?: number) => void; onUpdate: (attempt: Attempt) => void; onOpen: (id: string) => void; onPractice: (scope: Scope, title: string) => void }

export default function ReportView({ attempt, aiAvailable, managed = false, canSendToTeacher = false, onUpdate, onOpen, onPractice, onReset }: Props) {
  const { t, locale, intlLocale } = useStudentText()
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState(false)
  const [error, setError] = useState('')
  const [translating, setTranslating] = useState(false)
  const [mistakes, setMistakes] = useState(false)
  const report = attempt.report
  if (!report) return <p>{t("This report is unavailable.")}</p>
  const errors = report.parts.flatMap(part => part.outcomes ?? []).filter(item => item.earned < item.max)
  const measured = report.parts.filter(part => part.max > 0 && part.points !== null)
  const total = measured.reduce((sum, item) => sum + (item.points ?? 0), 0)
  const max = measured.reduce((sum, item) => sum + item.max, 0)
  const feedbackTitle = levelOf(attempt.level).papers[attempt.paper].label
  const missingTranslation = locale === 'es' && reportNeedsSpanish(report)
  const weak = report.parts.find(part => part.outcomes?.some(item => item.earned < item.max)) ?? report.parts.find(item => item.part !== 0)
  const turns = attempt.turns.length ? attempt.turns : report.turns ?? []
  const writingAnswer = (part: Feedback) => part.taskId && attempt.answers[taskKey('writing', part.part, part.taskId)]
  const hasResponse = attempt.paper === 'speaking'
    ? turns.some(turn => turn.role === 'candidate' && (turn.media || turn.text.trim()))
    : report.parts.some(part => writingAnswer(part)?.trim())

  async function markWithAI() {
    setBusy(true); setError('')
    try { onUpdate(await api<Attempt>('attempts/' + attempt.id + '/mark-ai', 'POST')) }
    catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  async function translateComments() {
    setTranslating(true); setError('')
    try { onUpdate(await api<Attempt>('attempts/' + attempt.id + '/translate-feedback', 'POST')) }
    catch (e) { setError(message(e)) }
    finally { setTranslating(false) }
  }

  async function sendToTeacher() {
    setBusy(true); setError('')
    try { onUpdate(await api<Attempt>('attempts/' + attempt.id + '/send-to-teacher', 'POST')) }
    catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  async function revise(part: number) {
    setBusy(true); setError('')
    try { const result = await api<Attempt>('attempts/' + attempt.id + '/revise', 'POST', { part }); onOpen(result.id) }
    catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  async function removeAudio() {
    setBusy(true); setError('')
    try { onUpdate(await api<Attempt>('attempts/' + attempt.id + '/recordings', 'DELETE')); setRemove(false) }
    catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  return <section className="report-view">
    <div className="report-hero surface"><div><span className="eyebrow">{t(report.sample ? 'SAMPLE REPORT' : 'MARKING COMPLETE')}</span><h1>{t(feedbackTitle)} #{attempt.examReference}</h1><strong className="elapsed">{t('Time taken')} · {formatTime(elapsedSeconds(attempt.startedAt, report.attemptedAt))}</strong><p>{t(report.sample ? 'This sample shows how feedback works. The marks and comments are illustrative.' : 'Review your answers and choose what to practise next.')}</p>
      {weak && <button className="btn btn-primary" onClick={() => onPractice({ mode: 'review', paper: attempt.paper, part: weak.part, focus: weak.outcomes?.find(item => item.earned < item.max)?.skill ?? weak.title }, t('Practise {paper}', { paper: t(weak.title) }))}><Target size={17} />{t('Practise this skill')}</button>}</div>
      <div className="report-counter">{max > 0 ? <><strong>{total}<span>/{max}</span></strong><small>{t(report.sample ? 'Sample marks' : 'Raw marks')}</small></> : <ClipboardCheck size={42} />}</div>
    </div>
    {attempt.review?.state === 'pending' && <p className="notice" role="status">{t('Your teacher has this {paper} and will mark it. The feedback below is only an example until then.', { paper: t(attempt.paper === 'speaking' ? 'Speaking' : 'Writing') })}</p>}
    {attempt.review?.state === 'reviewed' && report.reviewer && <p className="notice" role="status">{t('Marked by {reviewer}.', { reviewer: report.reviewer })}</p>}
    {missingTranslation && <div className="notice">
      <span>{t('Some comments were saved in English.')}</span>
      {aiAvailable && <>
        <small>{t('Translation uses your AI allowance. Your score and exam answers stay unchanged.')}</small>
        <button type="button" className="btn btn-outline" disabled={translating || busy} onClick={() => void translateComments()}>
          {t(translating ? 'Translating…' : 'Translate comments with AI')}
        </button>
      </>}
    </div>}
    {report.sample && hasResponse && !attempt.review && <div className="notice">
      {aiAvailable ? <>
        <span>{managed ? t('Get personal feedback on your {paper} in place of this example.', { paper: t(attempt.paper === 'speaking' ? 'Speaking' : 'Writing').toLowerCase() })
          : 'Send your ' + (attempt.paper === 'speaking' ? 'recordings and transcript' : 'writing') + ' to OpenAI to replace this sample with personal feedback. API charges apply.'}</span>
        <button className="btn btn-primary" disabled={busy} onClick={() => void markWithAI()}><Sparkles size={17} />{t("Mark with AI")}</button>
      </> : !managed ? <span>Add an OpenAI API key in Settings to get AI feedback on this attempt.</span> : <>
        <span>{t("Personal AI feedback is not available for your account right now.")}</span>
        {canSendToTeacher && <button className="btn btn-primary" disabled={busy} onClick={() => void sendToTeacher()}>{t("Send to my teacher")}</button>}
      </>}
    </div>}
    {attempt.error && <p className="notice notice-error" role="alert">{t(attempt.error)}</p>}
    {!report.sample && report.parts.some(part => part.part === 0 && part.points === null) && <p className="notice">{t("There was too little evidence for a total Speaking score. Check the individual criteria below.")}</p>}
    {(attempt.mode === 'exam' || attempt.previousId) && <div className="inline-actions">
      {attempt.mode === 'exam' && <button className="text-button" disabled={busy} onClick={() => onReset()}><RotateCcw size={16}/>{' '}{t("Reset entire paper")}</button>}
      {attempt.previousId && <button className="text-button" onClick={() => onOpen(attempt.previousId!)}>{t("Previous report")}{' '}<ArrowRight size={16}/></button>}
    </div>}
    {error && <p className="notice notice-error" role="alert">{t(error)}</p>}
    <ScoreStrip skills={report.skills} overall={report.overall} grade={report.grade} level={attempt.level} />
    <div className="section-heading"><div><h2>{t("How to improve by part")}</h2><p>{t("Check the evidence and try the suggested exercise.")}</p></div></div>
    {errors.length > 0 && <button className="btn btn-outline mistakes-toggle" aria-pressed={mistakes} onClick={() => setMistakes(!mistakes)}>
      {t(mistakes ? 'Show all questions' : 'Review mistakes')} · {errors.length}
    </button>}
    <div className="feedback-list">{report.parts.filter(part => !mistakes || part.outcomes?.some(item => item.earned < item.max)).map((part, index) => <details className="surface feedback-part" key={part.part} open={index === 0 || undefined}>
      <summary><span className={'paper-icon ' + attempt.paper}>{part.part || <ClipboardCheck size={20} />}</span>
        <span><small>{part.part ? t('Part {n}', { n: part.part }) : t('Overall assessment')}</small><strong>{t(part.title)}</strong></span>
        {part.points !== null && <span className="pill">{t('{points}/{max} marks', { points: part.points, max: part.max })}</span>}<ChevronDown size={20} className="summary-chevron" /></summary>
      <div className="feedback-content">
        {writingAnswer(part) && <details className="revision"><summary>{t("Your submitted answer")}</summary><p lang="en">{writingAnswer(part)}</p></details>}
        <FeedbackBody part={feedbackInLanguage(mistakes ? { ...part, outcomes: part.outcomes?.filter(item => item.earned < item.max) } : part, locale)} previous={part.sample ? undefined : attempt.previousReport?.parts.find(item => !item.sample && item.part === part.part)} />
        {attempt.mode === 'exam' && part.part > 0 && <button className="btn btn-outline" disabled={busy} onClick={() => onReset(part.part)}><RotateCcw size={17}/>{t('Reset Part {n}', { n: part.part })}</button>}
        {attempt.paper === 'writing' && part.part > 0 && <button className="btn btn-outline" disabled={busy} onClick={() => void revise(part.part)}><RotateCcw size={17} />{t("Rewrite and compare")}</button>}
        {part.part > 0 && <button className="text-button practice-feedback" onClick={() => onPractice({ mode: 'review', paper: attempt.paper, part: part.part, focus: part.outcomes?.find(item => item.earned < item.max)?.skill ?? part.title }, part.title)}>{t("Practise this part")}{' '}<ArrowRight size={16} /></button>}
      </div>
    </details>)}</div>
    {turns.length > 0 && <section className="surface speech-turns"><h2><AudioLines size={22} />{' '}{t("Transcript and recordings")}</h2>
      {turns.map(turn => <div className="speech-row" key={turn.id}><strong>{t(({ examiner: 'Examiner', partner: 'Partner', candidate: 'You' })[turn.role])} · {t('Part {n}', { n: turn.part })}</strong>
        <span className="speech-time">{new Date(turn.at).toLocaleTimeString(intlLocale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
        {turn.text ? <p lang="en">{turn.text}</p> : <p>{t(report.sample ? 'Local demo recording.' : 'Transcript unavailable.')}</p>}
        {turn.media && <audio controls preload="metadata" aria-label={t("Play turn")} src={turn.media.url} />}</div>)}
      <button className="text-button danger" onClick={() => setRemove(true)}><Trash2 size={16} />{' '}{t("Delete recordings and transcript")}</button>
    </section>}
    {remove && <div className="modal-backdrop"><div className="surface modal" role="dialog" aria-modal="true" aria-labelledby="remove-title"><h2 id="remove-title">{t("Delete recordings?")}</h2><p>{t("This removes all audio and transcripts for this attempt. Your results and feedback will stay available.")}</p><div className="inline-actions"><button className="btn btn-outline" disabled={busy} onClick={() => setRemove(false)}>{t("Cancel")}</button><button className="btn btn-danger" disabled={busy} onClick={() => void removeAudio()}>{t("Delete files")}</button></div></div></div>}
  </section>
}

function FeedbackBody({ part, previous }: { part: Feedback; previous?: Feedback }) {
  const { t, locale } = useStudentText()
  return <>
    <p>{part.summary}</p>
    <div className="coaching-grid"><div><span><Check size={17} />{' '}{t("What went well")}</span><p>{part.strengths.length ? part.strengths.join(' ') : t('Review the evidence to identify a useful strategy for this part.')}</p></div>
      <div><span><Target size={17} />{' '}{t("What to improve")}</span><p>{part.priority}</p></div>
      <div><span><BookOpen size={17} />{' '}{t("How to practise")}</span><p>{part.exercise}</p></div></div>
    {part.criteria && <div className="criteria"><h3>{t("Assessment criteria")}</h3>{part.criteria.map(item => {
      const prior = previous?.criteria?.find(criterion => criterion.name === item.name)
      const delta = prior?.score != null && item.score != null ? item.score - prior.score : null
      return <div key={item.name} className="criterion"><div><strong>{t(item.name)}</strong><span className="pill">{item.score === null ? t('Unable to assess') : item.score + '/5'}{delta !== null ? ' · ' + (delta >= 0 ? '+' : '') + delta : ''}</span></div><p>{item.evidence}</p>{item.advice && <p>{item.advice}</p>}</div>
    })}</div>}
    {part.revision && <div className="revision"><h3>{t(part.taskId ? 'Suggested rewrite' : 'Sample answer')}</h3><p lang="en">{part.revision}</p></div>}
    {part.outcomes && <div className="outcomes">{part.outcomes.map(item => <article className={'outcome ' + (item.earned === item.max ? 'correct' : '')} key={item.id}>
      <div className="outcome-title"><strong>{t('Question {n}', { n: item.number })}</strong><span className="pill">{item.earned}/{item.max}</span></div>
      <p><strong>{t("Your answer")}</strong> {item.answer ? <span lang="en">{item.answer}</span> : t('Blank')}</p>
      <p><strong>{t("Accepted answer")}</strong> <span lang="en">{item.correct.join(' / ')}</span></p>
      {item.evidence && <blockquote lang="en">{item.evidence}</blockquote>}
      <p lang={locale === 'es' && !item.spanish ? 'en' : undefined}>{item.explanation}</p>
      {item.earned < item.max && item.distractors && <p lang={locale === 'es' && !item.spanish ? 'en' : undefined}>{item.distractors}</p>}
      {item.clip && <audio controls preload="none" src={item.clip.url} aria-label={t('Audio for question {n}', { n: item.number })} />}
    </article>)}</div>}
    {part.transcript?.length ? <details className="transcript-details"><summary><AudioLines size={17} />{' '}{t("View full transcript")}</summary>
      {part.transcript.map((clip, index) => <div key={clip.id} className="transcript-block"><h3>{t('Recording {n}', { n: index + 1 })}</h3>
        {clip.media && <audio controls preload="none" src={clip.media.url} aria-label={t('Full recording {n}', { n: index + 1 })} />}
        {clip.lines.map((line, lineIndex) => <p key={lineIndex}><strong>{t('Speaker {n}.', { n: line.voice + 1 })}</strong> <span lang="en">{line.text}</span></p>)}</div>)}
    </details> : null}
  </>
}
