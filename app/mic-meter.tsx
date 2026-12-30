'use client'

import { useEffect, useRef, useState } from 'react'
import { turnDetector } from '../lib/turn-detection'
import { useStudentText } from './student-language'

export default function MicMeter({ input, automatic, onSilence }: {
  input: MediaStream; automatic: boolean; onSilence: () => void
}) {
  const { t } = useStudentText()
  const meter = useRef<HTMLDivElement>(null)
  const finish = useRef(onSilence)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => { finish.current = onSilence }, [onSilence])
  useEffect(() => {
    let context: AudioContext | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    try {
      context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 2048
      context.createMediaStreamSource(input).connect(analyser)
      const buffer = new Float32Array(analyser.fftSize)
      const detect = turnDetector()
      void context.resume().catch(() => setUnavailable(true))
      timer = setInterval(() => {
        if (context?.state !== 'running') return
        analyser.getFloatTimeDomainData(buffer)
        let power = 0
        for (const sample of buffer) power += sample * sample
        const level = Math.sqrt(power / buffer.length)
        meter.current?.style.setProperty('--level', Math.min(1, Math.sqrt(level * 6)).toFixed(2))
        if (automatic && detect(level, performance.now())) finish.current()
      }, 70)
    } catch { setUnavailable(true) }
    return () => { clearInterval(timer); void context?.close() }
  }, [input, automatic])
  return unavailable ? <small>{t('Use End my turn to send your answer.')}</small> :
    <div className="mic-level" aria-label={t('Microphone level')} ref={meter}><span /></div>
}
