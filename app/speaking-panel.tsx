'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowRight, Check, Clock3, Headphones, LoaderCircle, Mic, Play, Radio, Square, Volume2 } from 'lucide-react'
import { formatTime, type Attempt, type Media, type Turn } from '../lib/exam'
import { phaseCaption, phasesFor, photoInstruction, type LevelPhase as Phase } from '../lib/speaking-levels'
import MicMeter from './mic-meter'
import { api, message } from './client'
import { useStudentText } from './student-language'

type Capture = {
  recorder: MediaRecorder
  chunks: Blob[]
  phase: Phase
  done: Promise<Blob>
  started: number
  requestId: string
}
type Props = { attempt: Attempt; managed?: boolean; beforeSubmit: RefObject<(() => Promise<void>) | null> }

function readLocal(id: string) {
  try { return Math.max(0, Number(localStorage.getItem('b2-speaking-' + id)) || 0) }
  catch { return 0 }
}

export default function SpeakingPanel({ attempt, managed = false, beforeSubmit }: Props) {
  const { t } = useStudentText()
  const phases = useMemo(() => phasesFor(attempt.level, attempt.units), [attempt.level, attempt.units])
  const [index, setIndex] = useState(0)
  const [recording, setRecording] = useState(false)
  const [micReady, setMicReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [live, setLive] = useState(false)
  const [recordedMode, setRecordedMode] = useState(true)
  const [handsFree, setHandsFree] = useState(true)
  const [speaker, setSpeaker] = useState<'Examiner' | 'Partner' | null>(null)
  const [waiting, setWaiting] = useState('')
  const [caption, setCaption] = useState('')
  const [liveState, setLiveState] = useState('Listening')
  const generation = useRef(0)
  const prompts = useRef(new Map<string, Media>())
  const speechId = useRef(0)
  const [started, setStarted] = useState<number | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [error, setError] = useState('')
  const [turns, setTurns] = useState(attempt.turns)
  const stream = useRef<MediaStream | null>(null)
  const capture = useRef<Capture | null>(null)
  const lastUpload = useRef<Promise<unknown>>(Promise.resolve())
  const rtc = useRef<RTCPeerConnection | null>(null)
  const remoteAudio = useRef<HTMLAudioElement>(null)
  const promptAudio = useRef<HTMLAudioElement | null>(null)
  const advancing = useRef(false)
  const disposed = useRef(false)
  const phase = phases[index]
  const unit = attempt.units.find(unit => unit.part === phase?.part)
  const task = unit?.speaking
  const strict = attempt.mode === 'exam'
  const done = index >= phases.length
  const ownership = useRef(attempt.id)
  useEffect(() => {
    if (!done) return
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
    setMicReady(false)
  }, [done])

  useEffect(() => { setIndex(Math.min(phases.length, readLocal(attempt.id))) }, [attempt.id, phases.length])

  const ensureMic = useCallback(async () => {
    if (stream.current?.active) return stream.current
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Your browser cannot use the microphone. Open the app on localhost in Chrome or Edge.')
    try {
      const opened = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      stream.current = opened
      if (disposed.current) opened.getTracks().forEach(track => track.stop())
      else {
        setMicReady(true)
        // An unplugged headset ends the track silently. Keep what was recorded so far and say what happened.
        opened.getAudioTracks().forEach(track => { track.onended = () => {
          if (disposed.current || stream.current !== opened) return
          setMicReady(false)
          if (capture.current?.recorder.state === 'recording') capture.current.recorder.stop()
          setError('The microphone was disconnected. Your answer so far is kept. End your turn, then press "Test microphone" to reconnect.')
        } })
      }
      return opened
    } catch { throw new Error('Could not access the microphone. Check your browser permissions and try again.') }
  }, [])

  const stopVoice = useCallback(async () => {
    const peer = rtc.current
    if (peer) { rtc.current = null; peer.close() }
    setLive(false)
    if (remoteAudio.current) remoteAudio.current.srcObject = null
    if (peer && attempt.source === 'ai') await api('attempts/' + attempt.id + '/close-voice', 'POST').catch(() => undefined)
  }, [attempt.id, attempt.source])

  useEffect(() => {
    disposed.current = false
    return () => {
      disposed.current = true
      generation.current++
      promptAudio.current?.pause()
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
      if (capture.current?.recorder.state === 'recording') capture.current.recorder.stop()
      stream.current?.getTracks().forEach(track => track.stop())
      stream.current = null
      if (rtc.current) {
        rtc.current.close(); rtc.current = null
        void fetch('/api/attempts/' + ownership.current + '/close-voice', { method: 'POST', keepalive: true }).catch(() => undefined)
      }
    }
  }, [])

  const playUtterance = useCallback(async (text: string, media?: Media, partner = false) => {
    if (disposed.current) return
    const serial = ++speechId.current
    promptAudio.current?.pause()
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    setSpeaker(partner ? 'Partner' : 'Examiner')
    if (partner) setCaption(text)
    try {
      if (media) {
        try {
          await new Promise<void>((resolve, reject) => {
            const element = new Audio(media.url)
            promptAudio.current = element
            element.onended = () => resolve()
            element.onerror = () => reject(new Error('Audio unavailable'))
            element.onpause = () => resolve()
            void element.play().catch(reject)
          })
          return
        } catch { /* Continue with browser speech when a clip cannot be played. */ }
      }
      if (!text || typeof speechSynthesis === 'undefined') return
      await new Promise<void>(resolve => {
        const speech = new SpeechSynthesisUtterance(text)
        const deadline = setTimeout(() => { speechSynthesis.cancel(); resolve() }, Math.max(5000, text.length * 95))
        const finish = () => { clearTimeout(deadline); resolve() }
        speech.lang = 'en-GB'
        speech.rate = partner ? 1.01 : 0.98
        const rank = (v: SpeechSynthesisVoice) => (v.lang === 'en-GB' ? 2 : 0) + (/natural|neural/i.test(v.name) ? 3 : 0)
        const voices = speechSynthesis.getVoices().filter(voice => voice.lang.startsWith('en') && voice.localService).sort((a, b) => rank(b) - rank(a))
        if (voices.length) speech.voice = partner ? (voices[1] ?? voices[0]) : voices[0]
        speech.onend = finish
        speech.onerror = finish
        speechSynthesis.speak(speech)
      })
    } finally { if (serial === speechId.current) setSpeaker(null) }
  }, [])

  const record = useCallback(async (step: Phase) => {
    if (capture.current || disposed.current || advancing.current) return
    const active = generation.current
    const media = await ensureMic()
    if (active !== generation.current || disposed.current || capture.current) return
    const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(mime => MediaRecorder.isTypeSupported(mime))
    const recorder = new MediaRecorder(media, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined)
    const chunks: Blob[] = []
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' }))
      recorder.onerror = () => reject(new Error('The browser interrupted recording.'))
    })
    recorder.start(500)
    capture.current = { recorder, chunks, phase: step, done, started: Date.now(), requestId: crypto.randomUUID() }
    setRecording(true)
  }, [ensureMic])

  const upload = useCallback(async (reply = false) => {
    const current = capture.current
    if (!current) { await lastUpload.current.catch(() => undefined); return }
    capture.current = null
    if (current.recorder.state !== 'inactive') current.recorder.stop()
    setRecording(false)
    const elapsed = (Date.now() - current.started) / 1000
    const active = generation.current
    const currentStage = () => !disposed.current && active === generation.current && !advancing.current
    const saving = async () => {
      const blob = await current.done
      if (blob.size < 100 || elapsed < 0.25) return
      setWaiting(attempt.source === 'ai' ? 'Transcribing…' : 'Saving…')
      const data = new FormData()
      const extension = blob.type.startsWith('audio/mp4') ? 'm4a' : blob.type.startsWith('audio/ogg') ? 'ogg' : 'webm'
      data.set('audio', blob, 'turn.' + extension)
      data.set('phase', current.phase.id)
      data.set('requestId', current.requestId)
      data.set('duration', String(Math.min(145, elapsed)))
      data.set('at', String(current.started))
      const turn = await api<Turn & { warning?: string }>('attempts/' + attempt.id + '/speech-turn', 'POST', data)
      setTurns(items => [...items.filter(item => item.id !== turn.id), turn])
      if (turn.warning) setError(turn.warning)
      if (reply && currentStage() && current.phase.kind === 'dialogue') {
        if (attempt.source === 'ai' && !turn.text.trim()) {
          if (!turn.warning) setError('No speech detected. Check the microphone and try again.')
          return
        }
        setWaiting('Partner is thinking…')
        const response = await api<Turn>('attempts/' + attempt.id + '/speech-reply', 'POST', { phase: current.phase.id, requestId: crypto.randomUUID() })
        if (!currentStage()) return
        setWaiting('')
        setTurns(items => [...items, response])
        await playUtterance(response.text, response.media, true)
        if (handsFree && currentStage()) await record(current.phase)
      }
    }
    const task = lastUpload.current.catch(() => undefined).then(saving)
    lastUpload.current = task
    try { await task } finally { setWaiting('') }
  }, [attempt.id, attempt.source, handsFree, record, playUtterance])

  useEffect(() => {
    beforeSubmit.current = async () => {
      generation.current++
      promptAudio.current?.pause()
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
      setStarted(null)
      await Promise.all([stopVoice(), upload(false)])
    }
    return () => { beforeSubmit.current = null }
  }, [beforeSubmit, stopVoice, upload])

  const next = useCallback(async () => {
    if (advancing.current) return
    generation.current++
    setStarted(null)
    advancing.current = true; setBusy(true); setError(''); setCaption(''); setWaiting('')
    promptAudio.current?.pause()
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    try {
      await stopVoice()
      await upload(false)
      setIndex(value => {
        const nextPhase = Math.min(value + 1, phases.length)
        try { localStorage.setItem('b2-speaking-' + attempt.id, String(nextPhase)) } catch {}
        return nextPhase
      })
      setStarted(null)
    } catch (e) { setError(message(e)) }
    finally { advancing.current = false; setBusy(false) }
  }, [attempt.id, phases.length, stopVoice, upload])

  useEffect(() => {
    if (!phase || started === null) return
    const update = () => {
      const seconds = phase.seconds - (Date.now() - started) / 1000
      setRemaining(Math.max(0, seconds))
      if (seconds <= 0) void next()
    }
    update()
    const timer = setInterval(update, 200)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [phase, started, next])

  async function connect(step: Phase) {
    setConnecting(true)
    try {
      const microphone = await ensureMic()
      const peer = new RTCPeerConnection()
      rtc.current = peer
      for (const track of microphone.getAudioTracks()) peer.addTrack(track, microphone)
      const channel = peer.createDataChannel('oai-events')
      channel.onmessage = event => {
        if (rtc.current !== peer) return
        try {
          const message = JSON.parse(event.data)
          if (message.type === 'input_audio_buffer.speech_started') { setLiveState('Your turn'); setCaption('') }
          if (message.type === 'input_audio_buffer.speech_stopped') setLiveState('Thinking…')
          if (message.type === 'output_audio_buffer.started') setLiveState('Partner speaking')
          if (message.type === 'output_audio_buffer.stopped') setLiveState('Listening')
          if (message.type === 'response.output_audio_transcript.done') setCaption(message.transcript)
          if (message.type === 'error') {
            setError('Live voice was interrupted. You can continue with recorded turns.')
            setRecordedMode(true)
            void stopVoice()
          }
        } catch { /* Ignore unrelated data channel packets. */ }
      }
      peer.ontrack = event => {
        if (rtc.current !== peer) return
        const element = remoteAudio.current
        if (!element) return
        element.srcObject = event.streams[0] ?? new MediaStream([event.track])
        void element.play().catch(() => undefined)
      }
      peer.onconnectionstatechange = () => {
        if (rtc.current !== peer) return
        if (peer.connectionState === 'connected') { setLive(true); setLiveState('Listening') }
        if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
          setLive(false); setRecordedMode(true)
          setError('Live audio was interrupted. You can continue with recorded turns.')
          void stopVoice()
        }
      }
      await peer.setLocalDescription(await peer.createOffer())
      const accepted = await api<{ sdp: string; id: string }>('attempts/' + attempt.id + '/realtime', 'POST', { phase: step.id, sdp: peer.localDescription?.sdp })
      if (disposed.current || rtc.current !== peer) {
        void api('attempts/' + attempt.id + '/close-voice', 'POST').catch(() => undefined)
        return
      }
      await peer.setRemoteDescription({ type: 'answer', sdp: accepted.sdp })
      if (rtc.current === peer) await record(step)
    } catch (e) {
      setError(message(e)); setRecordedMode(true)
      await stopVoice()
    } finally { setConnecting(false) }
  }

  async function replayQuestion(step: Phase) {
    setBusy(true)
    try {
      let media = prompts.current.get(step.id)
      if (!media) {
        const response = await api<{ media?: Media }>('attempts/' + attempt.id + '/speech-prompt', 'POST', { phase: step.id })
        media = response.media
        if (media) prompts.current.set(step.id, media)
      }
      await playUtterance(step.prompt, media)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  async function begin(step: Phase) {
    setBusy(true); setError(''); setCaption('')
    const active = generation.current
    try {
      if (step.kind === 'answer' || step.kind === 'dialogue') await ensureMic()
      let prompt: { text: string; media?: Media } = { text: step.prompt }
      try { prompt = await api<typeof prompt>('attempts/' + attempt.id + '/speech-prompt', 'POST', { phase: step.id }) }
      catch (e) { setError(message(e)) }
      if (active !== generation.current) return
      if (prompt.media) prompts.current.set(step.id, prompt.media)
      await playUtterance(prompt.text, prompt.media)
      if (active !== generation.current || disposed.current || advancing.current) return
      if (step.kind !== 'partner' && !(step.kind === 'dialogue' && !recordedMode)) setStarted(Date.now())
      setRemaining(step.seconds)
      if (step.kind === 'answer') await record(step)
      else if (step.kind === 'partner') {
        setWaiting('Preparing the comparison…')
        const turn = await api<Turn>('attempts/' + attempt.id + '/speech-reply', 'POST', { phase: step.id, requestId: crypto.randomUUID() })
        if (active !== generation.current) return
        setStarted(Date.now()); setWaiting('')
        setTurns(items => [...items, turn])
        await playUtterance(turn.text, turn.media, true)
      } else if (step.kind === 'dialogue') {
        if (!recordedMode && attempt.source === 'ai') {
          await connect(step)
          if (generation.current === active) setStarted(Date.now())
        } else if (handsFree) await record(step)
      }
    } catch (e) { setError(message(e)) }
    finally { setBusy(false); setWaiting('') }
  }

  async function recordedAction() {
    if (!phase || busy || advancing.current) return
    setBusy(true); setError('')
    try {
      if (recording) await upload(phase.kind === 'dialogue' && !live)
      else await record(phase)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  if (done || !phase || !task) return <div className="surface empty"><Check size={26} /><h2>{t("Speaking complete")}</h2><p>{t("Submit this paper to review your transcript and marks.")}</p></div>
  const collaborative = phase.part === 3
  const dialogue = phase.kind === 'dialogue'
  const automatic = dialogue && handsFree && recordedMode
  const deviceStatus = speaker ? speaker + ' speaking' : waiting || (live ? liveState : recording ? 'Recording' : micReady ? 'Microphone ready' : 'Microphone')
  const photosFrom = phase.photoFrom ?? 0
  const instruction = photoInstruction(attempt.level, phase)
  return <section className="speaking-area">
    <div className="speaking-progress">
      <span className="paper-icon speaking"><Mic size={22} /></span><div><h2>{t('Part {n}', { n: phase.part })} · {t(unit?.title ?? '')}</h2><p>{t('Turn {n} of {total}', { n: index + 1, total: phases.length })} · {t(phase.label)}</p></div>
      <span className="time-badge" role="timer"><Clock3 size={17} />{formatTime(started ? remaining : phase.seconds)}</span>
    </div>
    {error && <div className="notice notice-error" role="alert">{t(error)}</div>}
    <div className="speaking-grid">
      <article className="surface speaking-prompt">
        {collaborative ? <>
          <div className="task-caption"><span className="eyebrow">{t('PART {n} · COLLABORATIVE TASK', { n: phase.part })}</span>
            <span>{t('2 minutes to discuss · 1 minute to decide')}</span></div>
          {unit?.instructions && phase.kind === 'prepare' && <p lang="en">{unit.instructions}</p>}
          <p className="task-instruction" aria-live="polite">{phase.kind === 'prepare'
            ? t('Take 15 seconds to look at the question and the five ideas.')
            : phase.index === 1 ? t('Talk together about the question in the centre. Consider each idea.') : <span lang="en">{phase.prompt}</span>}</p>
          <SpiderDiagram question={task.question} ideas={task.ideas}/>
        </> : <>
          <span className="eyebrow">{phase.photoCount && phase.photoCount > 1 ? t('PHOTOGRAPHS · SET {n}', { n: photosFrom ? 2 : 1 }) : t(phaseCaption(attempt.level, phase))}</span>
          <h2 className={phase.photoCount ? 'photo-question' : ''} lang="en">{phase.prompt}</h2>
          {instruction && <p lang="en">{instruction}</p>}
        </>}
        {phase.photoCount && task.visuals.length > 0 && <div className={'photo-pair photos-' + phase.photoCount} lang="en">
          {task.visuals.slice(photosFrom, photosFrom + phase.photoCount).map((photo, picture) =>
            photo.quadrant !== undefined
              ? <div key={picture} className={'exam-photo quadrant q' + photo.quadrant} style={{ backgroundImage: 'url(' + photo.url + ')' }} role="img" aria-label={task.photos[photosFrom + picture]} />
              : <img key={picture} className="exam-photo" src={photo.url} alt={task.photos[photosFrom + picture]} />)}
        </div>}
      </article>
      <aside className="surface speaking-controls">
        <div className="speaking-device"><span className={'device-icon ' + (recording ? 'recording' : '')}><Mic size={24} /></span><strong aria-live="polite">{t(deviceStatus)}</strong></div>
        {micReady && stream.current && <MicMeter input={stream.current} automatic={automatic && recording && !busy} onSilence={() => { if (capture.current) void recordedAction() }} />}
        {dialogue && attempt.source === 'ai' && started === null && <div className="voice-modes" role="group" aria-label={t("Conversation mode")}>
          <button type="button" disabled={busy} aria-pressed={recordedMode} onClick={() => setRecordedMode(true)}>{t("Economy")}</button>
          <button type="button" disabled={busy} aria-pressed={!recordedMode} onClick={() => setRecordedMode(false)}>{t("Live voice")}</button>
        </div>}
        <p>{attempt.source === 'demo' ? t(dialogue ? 'Practise with scripted replies.' : 'Record and play back your voice.') + ' ' + t(managed ? 'Your recordings are private to you and your teacher.' : 'Recordings stay local unless you choose AI marking.')
          : t(!dialogue ? 'Listen to the examiner, then take your turn.'
          : recordedMode ? (managed ? 'Your partner answers after each turn.' : 'Short replies based on your transcript. No live call.') : (managed ? 'Speak freely and interrupt naturally, like a real conversation.' : 'Speak freely and interrupt naturally. Live API charges apply.'))}</p>
        {dialogue && recordedMode && <label className="voice-auto"><input type="checkbox" checked={handsFree} disabled={busy} onChange={event => setHandsFree(event.target.checked)} />{t("Hands-free turns")}</label>}
        {automatic && <small className="voice-hint">{t('Pause for about two seconds to let your partner speak. The mic resumes afterwards.')}</small>}
        {dialogue && speaker === 'Partner' && <button className="btn btn-primary wide" onClick={() => {
          promptAudio.current?.pause()
          if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
        }}><Mic size={16}/>{t(handsFree ? 'Your turn' : 'Stop reply')}</button>}
        {!strict && caption && <blockquote className="partner-caption"><strong>{t('Partner')}</strong><span lang="en">{caption}</span></blockquote>}
        {phase.kind !== 'prepare' && !micReady && <button className="btn btn-outline wide" onClick={() => { setError(''); void ensureMic().catch(e => setError(message(e))) }}><Mic size={17} />{t("Test microphone")}</button>}
        {started === null && <button className="btn btn-primary wide" disabled={busy} onClick={() => void begin(phase)}>{busy ? <LoaderCircle size={17} className="spin" /> : <Play size={17} />}{t(phase.kind === 'prepare' ? 'Start preparation' : 'Start turn')}</button>}
        {started !== null && !speaker && (phase.kind === 'answer' || phase.kind === 'dialogue' && recordedMode) && <button className="btn btn-outline wide" disabled={busy} onClick={() => void recordedAction()}>{recording ? <Square size={16} /> : <Mic size={16} />}{t(recording ? 'End my turn' : 'Record my answer')}</button>}
        {connecting && <span className="notice"><LoaderCircle size={16} className="spin" /> {t('Connecting…')}</span>}
        {live && <span className="pill live-pill"><Radio size={16} /> {t('Live')}</span>}
        {dialogue && started !== null && attempt.source === 'ai' && !recordedMode && <button className="text-button" disabled={busy || connecting} onClick={() => { setRecordedMode(true); void stopVoice() }}>{t('Use recorded turns')}</button>}
        {!strict && <button className="text-button" disabled={busy || recording || !!speaker || live} onClick={() => void replayQuestion(phase)}><Volume2 size={16} /> {t('Play question')}</button>}
        <button className="btn btn-outline wide" disabled={busy && !started} onClick={() => void next()}>{t(phase.kind === 'prepare' ? 'Go to discussion' : 'Continue')} <ArrowRight size={17} /></button>
        <audio ref={remoteAudio} autoPlay />
      </aside>
    </div>
    {!strict && turns.length > 0 && <div className="surface speech-turns"><h2><Headphones size={19} /> {t('Your turns')}</h2>{turns.map(turn => <div key={turn.id} className="speech-row"><strong>{t(turn.role === 'candidate' ? 'You' : turn.role === 'partner' ? 'Partner' : 'Examiner')} · {t('Part {n}', { n: turn.part })}</strong>{turn.text && <p lang="en">{turn.text}</p>}{turn.media && <audio src={turn.media.url} controls />}</div>)}</div>}
  </section>
}

function SpiderDiagram({ question, ideas }: { question: string; ideas: string[] }) {
  const { t } = useStudentText()
  // The six cards share a three-row grid. Lines run behind the cards to their centres.
  return <figure className="spider" aria-label={t("Discussion diagram")}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {[[14, 16.67], [86, 16.67], [14, 50], [86, 50], [50, 83.33]].map(([x, y], i) =>
        <line key={i} x1={50} y1={i < 2 ? 16.67 : 33.33} x2={x} y2={y} vectorEffect="non-scaling-stroke" />)}
    </svg>
    <figcaption lang="en">{question}</figcaption>
    {ideas.map((idea, index) => <div key={index} className={'spider-node node-' + index} lang="en">{idea}</div>)}
  </figure>
}
