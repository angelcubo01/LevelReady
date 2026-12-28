import type { CueMedia } from '../listening'
import audio from './audio.json'
import { listeningDemo, speakingDemo, writingDemo } from './papers'
import { readingDemo } from './reading'

export const demoVoice = audio as Record<string, CueMedia>
export const demoUnits = [...readingDemo, ...writingDemo, ...listeningDemo.map(unit => ({
  ...unit, clips: unit.clips.map(clip => ({ ...clip, media: demoVoice[clip.id] })),
})), ...speakingDemo]
