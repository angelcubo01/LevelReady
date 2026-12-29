'use client'

import { useState } from 'react'
import { ArrowRight, AudioLines, BookOpen, Check, ChevronDown, ClipboardCheck, RotateCcw, Sparkles, Target, Trash2 } from 'lucide-react'
import { elapsedSeconds, formatTime, PAPERS, taskKey, type Attempt, type Feedback, type Scope, type Score } from '../lib/exam'
import { api, message } from './client'

export function ScoreStrip({ skills, overall, grade }: { skills: Score[]; overall?: number | null; grade?: string | null }) {
  if (!skills.length) return null
  return <section className="surface score-strip"><div className="score-head"><span className="eyebrow">ESTIMATED RESULTS</span><h2>Cambridge English Scale</h2>
    {overall != null && <div className="overall-score"><strong>{overall}</strong><span>{grade}</span></div>}</div>
    <div className="score-grid">{skills.map(score => <div key={score.skill} className="score-item"><span>{score.skill}</span><strong>{score.scale ?? '<122'}{score.outside && score.scale !== null ? '*' : ''}</strong><small>{score.raw}/{score.max} raw marks</small></div>)}</div>
    {skills.some(score => score.outside) && <p className="score-note">* This result falls outside the published practice test reference points.</p>}</section>
}

type Props = { attempt: Attempt; aiAvailable: boolean; managed?: boolean; canSendToTeacher?: boolean; onReset: (part?: number) => void; onUpdate: (attempt: Attempt) => void; onOpen: (id: string) => void; onPractice: (scope: Scope, title: string) => void }

export default function ReportView({ attempt, aiAvailable, managed = false, canSendToTeacher = false, onUpdate, onOpen, onPractice, onReset }: Props) {
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState(false)
  const [error, setError] = useState('')
  const report = attempt.report
  if (!report) return <p>This report is unavailable.</p>
  const measured = report.parts.filter(part => part.max > 0 && part.points !== null)
  const total = measured.reduce((sum, item) => sum + (item.points ?? 0), 0)
  const max = measured.reduce((sum, item) => sum + item.max, 0)
  const feedbackTitle = PAPERS[attempt.paper].label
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
    <div className="report-hero surface"><div><span className="eyebrow">{report.sample ? 'SAMPLE REPORT' : 'MARKING COMPLETE'}</span><h1>{feedbackTitle} #{attempt.examReference}</h1><strong className="elapsed">Time taken · {formatTime(elapsedSeconds(attempt.startedAt, attempt.endsAt, report.attemptedAt))}</strong><p>{report.sample ? 'This sample shows how feedback works. The marks and comments are illustrative.' : 'Review your answers and choose what to practise next.'}</p>
      {weak && <button className="btn btn-primary" onClick={() => onPractice({ mode: 'review', paper: attempt.paper, part: weak.part, focus: weak.outcomes?.find(item => item.earned < item.max)?.skill ?? weak.title }, 'Practise ' + weak.title)}><Target size={17} />Practise this skill</button>}</div>
      <div className="report-counter">{max > 0 ? <><strong>{total}<span>/{max}</span></strong><small>{report.sample ? 'Sample marks' : 'Raw marks'}</small></> : <ClipboardCheck size={42} />}</div>
    </div>
    {attempt.review?.state === 'pending' && <p className="notice" role="status">Your teacher has this {attempt.paper === 'speaking' ? 'Speaking' : 'Writing'} and will mark it. The feedback below is only an example until then.</p>}
    {attempt.review?.state === 'reviewed' && report.reviewer && <p className="notice" role="status">Marked by {report.reviewer}.</p>}
    {report.sample && hasResponse && !attempt.review && <div className="notice">
      {aiAvailable ? <>
        <span>{managed ? 'Get personal feedback on your ' + (attempt.paper === 'speaking' ? 'speaking' : 'writing') + ' in place of this example.'
          : 'Send your ' + (attempt.paper === 'speaking' ? 'recordings and transcript' : 'writing') + ' to OpenAI to replace this sample with personal feedback. API charges apply.'}</span>
        <button className="btn btn-primary" disabled={busy} onClick={() => void markWithAI()}><Sparkles size={17} />Mark with AI</button>
      </> : managed ? <>
        <span>Personal AI feedback is not available for your account right now.</span>
        {canSendToTeacher && <button className="btn btn-primary" disabled={busy} onClick={() => void sendToTeacher()}>Send to my teacher</button>}
      </> : <span>Add an OpenAI API key in Settings to get AI feedback. You can still review your work with this sample report.</span>}
    </div>}
    {attempt.error && <p className="notice notice-error" role="alert">{attempt.error}</p>}
    {!report.sample && report.parts.some(part => part.part === 0 && part.points === null) && <p className="notice">There was too little evidence for a total Speaking score. Check the individual criteria below.</p>}
    {(attempt.mode === 'exam' || attempt.previousId) && <div className="inline-actions">
      {attempt.mode === 'exam' && <button className="text-button" disabled={busy} onClick={() => onReset()}><RotateCcw size={16}/> Reset entire paper</button>}
      {attempt.previousId && <button className="text-button" onClick={() => onOpen(attempt.previousId!)}>Previous report <ArrowRight size={16}/></button>}
    </div>}
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    <ScoreStrip skills={report.skills} overall={report.overall} grade={report.grade} />
    <div className="section-heading"><div><h2>How to improve by part</h2><p>Check the evidence and try the suggested exercise.</p></div></div>
    <div className="feedback-list">{report.parts.map((part, index) => <details className="surface feedback-part" key={part.part} open={index === 0 || undefined}>
      <summary><span className={'paper-icon ' + attempt.paper}>{part.part || <ClipboardCheck size={20} />}</span>
        <span><small>{part.part ? 'Part ' + part.part : 'Overall assessment'}</small><strong>{part.title}</strong></span>
        {part.points !== null && <span className="pill">{part.points}/{part.max} marks</span>}<ChevronDown size={20} className="summary-chevron" /></summary>
      <div className="feedback-content">
        {writingAnswer(part) && <details className="revision"><summary>Your submitted answer</summary><p lang="en">{writingAnswer(part)}</p></details>}
        <FeedbackBody part={part} previous={part.sample ? undefined : attempt.previousReport?.parts.find(item => !item.sample && item.part === part.part)} />
        {attempt.mode === 'exam' && part.part > 0 && <button className="btn btn-outline" disabled={busy} onClick={() => onReset(part.part)}><RotateCcw size={17}/> Reset Part {part.part}</button>}
        {attempt.paper === 'writing' && part.part > 0 && <button className="btn btn-outline" disabled={busy} onClick={() => void revise(part.part)}><RotateCcw size={17} />Rewrite and compare</button>}
        {part.part > 0 && <button className="text-button practice-feedback" onClick={() => onPractice({ mode: 'review', paper: attempt.paper, part: part.part, focus: part.outcomes?.find(item => item.earned < item.max)?.skill ?? part.title }, part.title)}>Practise this part <ArrowRight size={16} /></button>}
      </div>
    </details>)}</div>
    {turns.length > 0 && <section className="surface speech-turns"><h2><AudioLines size={22} /> Transcript and recordings</h2>
      {turns.map(turn => <div className="speech-row" key={turn.id}><strong>{({ examiner: 'Examiner', partner: 'Partner', candidate: 'You' })[turn.role]} · Part {turn.part}</strong>
        <span className="speech-time">{new Date(turn.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
        <p lang="en">{turn.text || (report.sample ? 'Local demo recording.' : 'Transcript unavailable.')}</p>
        {turn.media && <audio controls preload="metadata" aria-label="Play turn" src={turn.media.url} />}</div>)}
      <button className="text-button danger" onClick={() => setRemove(true)}><Trash2 size={16} /> Delete recordings and transcript</button>
    </section>}
    {remove && <div className="modal-backdrop"><div className="surface modal" role="dialog" aria-modal="true" aria-labelledby="remove-title"><h2 id="remove-title">Delete recordings?</h2><p>This removes all audio and transcripts for this attempt. Your results and feedback will stay available.</p><div className="inline-actions"><button className="btn btn-outline" disabled={busy} onClick={() => setRemove(false)}>Cancel</button><button className="btn btn-danger" disabled={busy} onClick={() => void removeAudio()}>Delete files</button></div></div></div>}
  </section>
}

function FeedbackBody({ part, previous }: { part: Feedback; previous?: Feedback }) {
  return <>
    <p>{part.summary}</p>
    <div className="coaching-grid"><div><span><Check size={17} /> What went well</span><p>{part.strengths.length ? part.strengths.join(' ') : 'Review the evidence to identify a useful strategy for this part.'}</p></div>
      <div><span><Target size={17} /> What to improve</span><p>{part.priority}</p></div>
      <div><span><BookOpen size={17} /> How to practise</span><p>{part.exercise}</p></div></div>
    {part.criteria && <div className="criteria"><h3>Assessment criteria</h3>{part.criteria.map(item => {
      const prior = previous?.criteria?.find(criterion => criterion.name === item.name)
      const delta = prior?.score != null && item.score != null ? item.score - prior.score : null
      return <div key={item.name} className="criterion"><div><strong>{item.name}</strong><span className="pill">{item.score === null ? 'Unable to assess' : item.score + '/5'}{delta !== null ? ' · ' + (delta >= 0 ? '+' : '') + delta : ''}</span></div><p>{item.evidence}</p>{item.advice && <p>{item.advice}</p>}</div>
    })}</div>}
    {part.revision && <div className="revision"><h3>{part.taskId ? 'Suggested rewrite' : 'Sample answer'}</h3><p lang="en">{part.revision}</p></div>}
    {part.outcomes && <div className="outcomes">{part.outcomes.map(item => <article className={'outcome ' + (item.earned === item.max ? 'correct' : '')} key={item.id}>
      <div className="outcome-title"><strong>Question {item.number}</strong><span className="pill">{item.earned}/{item.max}</span></div>
      <p><strong>Your answer</strong> <span lang="en">{item.answer || 'Blank'}</span></p>
      <p><strong>Accepted answer</strong> <span lang="en">{item.correct.join(' / ')}</span></p>
      {item.evidence && <blockquote lang="en">{item.evidence}</blockquote>}
      <p>{item.explanation}</p>{item.earned < item.max && item.distractors && <p>{item.distractors}</p>}
      {item.clip && <audio controls preload="none" src={item.clip.url} aria-label={'Audio for question ' + item.number} />}
    </article>)}</div>}
    {part.transcript?.length ? <details className="transcript-details"><summary><AudioLines size={17} /> View full transcript</summary>
      {part.transcript.map((clip, index) => <div key={clip.id} className="transcript-block"><h3>Recording {index + 1}</h3>
        {clip.media && <audio controls preload="none" src={clip.media.url} aria-label={'Full recording ' + (index + 1)} />}
        {clip.lines.map((line, lineIndex) => <p lang="en" key={lineIndex}><strong>Speaker {line.voice + 1}.</strong> {line.text}</p>)}</div>)}
    </details> : null}
  </>
}
