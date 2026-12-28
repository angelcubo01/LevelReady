import type { Unit } from '../exam'
import { currentDemoPath, DEFAULT_LEVEL, isLevel, LEVEL_IDS, type Level } from '../levels'
import type { CueMedia } from '../listening'
import { demoExchanges as b2Exchanges } from '../speaking'
import * as b1 from './b1'
import * as b2 from './index'
import * as c1 from './c1'

// One entry per level. Each level has its own bundled units, recordings and
// scripted partner replies. The B2 replies live with the Speaking helpers.
type Demo = { demoUnits: Unit[]; demoVoice: Record<string, CueMedia>; demoExchanges: Record<string, string[]> }
const demos: Record<Level, Demo> = {
  b1: b1 as Demo,
  b2: { demoUnits: b2.demoUnits as Unit[], demoVoice: b2.demoVoice, demoExchanges: b2Exchanges },
  c1: c1 as Demo,
}

export const demoFor = (level: Level = DEFAULT_LEVEL) => demos[isLevel(level) ? level : DEFAULT_LEVEL]
export const demoUnitsFor = (level?: Level) => demoFor(level).demoUnits
export const demoVoiceFor = (level?: Level) => demoFor(level).demoVoice
export const demoExchangesFor = (level?: Level) => demoFor(level).demoExchanges

/** Every bundled recording of every level, whichever URL (old or new) a saved exam stores. */
export function findDemoClip(url: string) {
  const current = currentDemoPath(url)
  for (const level of LEVEL_IDS) {
    const clip = Object.values(demoVoiceFor(level)).find(item => currentDemoPath(item.url) === current)
    if (clip) return clip
  }
  return undefined
}

/** Bundled Speaking photographs, by current path. */
export function isDemoPhoto(url: string) {
  return /^\/demo\/(?:b1|b2|c1)\/(?:photo-\d+|speaking-photos)\.webp$/.test(currentDemoPath(url))
}
