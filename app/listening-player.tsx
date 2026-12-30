'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Headphones, LoaderCircle, Pause, Play } from 'lucide-react'
import { formatTime, type Attempt, type PublicUnit } from '../lib/exam'
import { cueStart, openingTrack, playKey, questionStart } from '../lib/listening'
import type { Level } from '../lib/levels'
import { api, message } from './client'
import { useStudentText } from './student-language'

type PlayerProps = {
  practice: boolean; introducing: boolean; finishIntro: () => void
  attemptId: string; unit: PublicUnit; question: number; clipId: string; src: string; level: Level
  used: number; onCount: (count: number) => void
}

export default function ListeningPlayer({ practice, introducing, finishIntro, attemptId, unit, question, clipId, src, level, used, onCount }: PlayerProps) {
  const { t, locale } = useStudentText()
  const ref = useRef<HTMLAudioElement>(null)
  // The parent keys this player by recording. Keep the same source when the
  // introduction ends, the play counter changes or a shared question changes.
  const [opening, setOpening] = useState(() => introducing ? used < 2 ? 'joined' : 'intro-only' : 'none')
  const [state, setState] = useState<'loading' | 'idle' | 'starting' | 'playing' | 'paused' | 'blocked' | 'failed'>('loading')
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const claim = useRef<'new' | 'pending' | 'granted' | 'failed'>('new')
  const waiting = useRef(false)
  const [speed, setSpeed] = useState(() => {
    if (!practice) return 1
    try {
      const rate = Number(sessionStorage.getItem('b2-practice-speed'))
      return [0.8, 0.9, 1, 1.1, 1.2].includes(rate) ? rate : 1
    } catch { return 1 }
  })
  const shared = unit.questions.filter(item => item.clip === clipId)
  const limit = !introducing && used >= 2 && state === 'idle'
  const title = shared.length > 1 ? t('Questions {first}–{last}', { first: shared[0].number, last: shared.at(-1)!.number }) : t('Question {n}', { n: question })
  const part = unit.part

  useEffect(() => {
    const audio = ref.current!
    const controller = new AbortController()
    const { signal } = controller
    let url: string | undefined
    async function prepare() {
      if (opening === 'none') {
        audio.src = src
        return
      }
      const file = await openingTrack(part, opening === 'joined' ? src : null, signal, level)
      if (signal.aborted) return
      url = URL.createObjectURL(file)
      audio.src = url
    }
    void prepare().catch(e => {
      if (!signal.aborted) { setState('failed'); setError(message(e)) }
    })
    return () => {
      controller.abort()
      audio.pause()
      if (url) URL.revokeObjectURL(url)
    }
  }, [opening, part, src, level, retry])

  useEffect(() => {
    const audio = ref.current!
    audio.preservesPitch = true
    audio.playbackRate = introducing ? 1 : speed
    if (practice) try { sessionStorage.setItem('b2-practice-speed', String(speed)) } catch {}
  }, [speed, practice, introducing, retry])

  async function claimPlay() {
    const { plays } = await api<{ plays: number }>('attempts/' + attemptId + '/play', 'POST', { part, question })
    onCount(plays)
  }

  async function refreshCount() {
    const latest = await api<Attempt>('attempts/' + attemptId).catch(() => undefined)
    if (latest) onCount(latest.plays[playKey(part, clipId)] ?? 0)
  }

  function progress(audio: HTMLAudioElement) {
    setPosition(audio.currentTime)
    if (!introducing || opening !== 'joined') return
    // Ask during the silent lead-in. Interrupted speech
    // must not use a play. Hold before the cue if the local API is slow.
    if (claim.current === 'new' && audio.currentTime >= cueStart - 1) {
      claim.current = 'pending'
      void claimPlay().then(() => {
        if (!audio.isConnected) return
        claim.current = 'granted'
        if (waiting.current) {
          waiting.current = false
          void audio.play().catch(() => setState('blocked'))
        }
      }, e => {
        if (!audio.isConnected) return
        audio.pause()
        claim.current = 'failed'
        waiting.current = false
        setError(message(e))
        setState('idle')
        finishIntro()
        void refreshCount()
      })
    }
    if (claim.current === 'pending' && audio.currentTime >= cueStart - .35) {
      waiting.current = true
      audio.pause()
    }
    if (claim.current === 'granted' && audio.currentTime >= questionStart) finishIntro()
  }

  // The spoken introduction is only instructions. If it cannot load, release the paper instead of
  // leaving every part tab, question and the Submit button locked behind a recording that will not play.
  useEffect(() => { if (state === 'failed' && introducing) finishIntro() }, [state, introducing, finishIntro])

  async function toggle() {
    const audio = ref.current
    if (!audio || limit || state === 'loading' || state === 'starting') return
    setError('')
    if (state === 'failed') {
      if (!introducing) setOpening('none')
      setState('loading')
      setRetry(current => current + 1)
      return
    }
    if (state === 'playing') {
      audio.pause()
      setState('paused')
      return
    }
    setState('starting')
    let reserved = state === 'paused'
    try {
      if (!introducing && !reserved) {
        await claimPlay()
        reserved = true
        if (!audio.isConnected) return
        audio.currentTime = opening === 'joined' ? questionStart : 0
        setPosition(audio.currentTime)
      }
      await audio.play()
    } catch (e) {
      if (!audio.isConnected) return
      setError(message(e))
      setState(introducing ? 'blocked' : reserved ? 'paused' : 'idle')
      if (!reserved && !introducing) void refreshCount()
    }
  }

  const busy = state === 'loading' || state === 'starting' || introducing && state === 'playing'
  const label = state === 'failed' ? 'Retry' : state === 'blocked' ? 'Play' : introducing && state === 'playing' ? 'Playing…'
    : busy ? 'Starting…' : state === 'playing' ? 'Pause' : state === 'paused' ? 'Resume'
    : limit ? 'No plays left' : used ? 'Play again' : 'Play recording'
  return <section className="surface audio-card" aria-label={t("Listening player")}>
    <span className="paper-icon listening"><Headphones size={22} /></span>
    <div className="audio-info"><h2>{title} · {shared.length > 1 ? t('Shared recording') : locale === 'es' ? 'Grabación' : 'Recording'}</h2>
      <p>{t('{n} of 2 plays used.', { n: used })} {t(shared.length > 1 ? 'All these questions share the same two plays.' : 'Switching tracks ends the current play.')}</p>
      {error && <p className="error-text" role="alert">{t(error)}</p>}
      <audio ref={ref} preload="auto"
        onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
        onCanPlay={() => setState(current => current === 'loading' ? 'idle' : current)}
        onPlaying={() => setState('playing')}
        onTimeUpdate={event => progress(event.currentTarget)}
        onPause={event => {
          if (!waiting.current && !event.currentTarget.ended) setState(current => current === 'playing' ? introducing ? 'blocked' : 'paused' : current)
        }}
        onEnded={() => { if (introducing) finishIntro(); setState('idle') }}
        onError={() => { setError('Could not load this recording.'); setState('failed') }} />
      <div className="listening-timeline">
        <progress value={position} max={duration || 1} aria-label={t("Recording progress")} />
        <span>{formatTime(Math.floor(position))} / {duration ? formatTime(Math.ceil(duration)) : '–:––'}</span>
        {practice && <select aria-label={t("Listening speed")} value={introducing ? 1 : speed} disabled={introducing} onChange={event => setSpeed(Number(event.target.value))}>
          {[0.8, 0.9, 1, 1.1, 1.2].map(rate => <option value={rate} key={rate}>{rate}×</option>)}
        </select>}
      </div>
    </div>
    <button className="btn btn-outline" disabled={busy || limit} onClick={() => void toggle()}>
      {busy ? <LoaderCircle className="spin" size={16}/> : state === 'playing' ? <Pause size={16}/> : limit ? <Check size={16}/> : <Play size={16}/>}
      {t(label)}
    </button>
  </section>
}
