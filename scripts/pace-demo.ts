import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { listeningDemo } from '../lib/demo/papers'
import manifest from '../lib/demo/audio.json'
import { joinSpeech, readWave, trimSpeech } from '../lib/wave'

// Optional mastering pass after rebuilding the demo. Keep the script and review
// timestamps aligned, including the individual lines of the long interview.
const scripts = listeningDemo.flatMap(unit => unit.clips)
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg'
for (const [id, info] of Object.entries(manifest)) {
  const script = scripts.find(clip => clip.id === id)
  const path = join('public', info.url)
  const { pcm, sampleRate } = readWave(readFileSync(path))
  const lines = info.segments.map((start, index) => {
    const end = info.segments[index + 1] ? info.segments[index + 1] - .22 : pcm.length / (2 * sampleRate)
    return trimSpeech(pcm.subarray(Math.round(start * sampleRate) * 2, Math.round(end * sampleRate) * 2), sampleRate)
  })
  const duration = joinSpeech(lines, sampleRate).duration
  const words = script?.lines.map(line => line.text).join(' ').trim().split(/\s+/).length
  const speed = words ? Math.max(.77, Math.min(1, duration * (id === 'library' || id === 'market' ? 158 : 168) / (words * 60))) : 1
  const adjusted = lines.map(line => {
    if (speed >= .985) return line
    const format = ['-f', 's16le', '-ar', String(sampleRate), '-ac', '1']
    const result = spawnSync(ffmpeg, ['-loglevel', 'error', ...format, '-i', 'pipe:0', '-af', 'atempo=' + speed, ...format, 'pipe:1'],
      { input: line, maxBuffer: 32 * 1024 * 1024, windowsHide: true })
    if (result.status !== 0 || !result.stdout.length) throw new Error('Install FFmpeg or set FFMPEG_PATH.')
    return result.stdout
  })
  const audio = joinSpeech(adjusted, sampleRate)
  info.duration = audio.duration
  info.segments = audio.segments
  writeFileSync(path, audio.file)
  if (words) console.log(id, audio.duration.toFixed(1), 'seconds', Math.round(words * 60 / audio.duration), 'wpm')
}
writeFileSync(join('lib', 'demo', 'audio.json'), JSON.stringify(manifest, null, 2) + '\n')
