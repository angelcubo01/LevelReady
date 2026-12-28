import type { Clip, Media, Paper, Question, Unit } from '../exam'
import { demoMediaPath, requirePart, type Level } from '../levels'
import { options, question } from './reading'

export { options, question }

/** A demo unit whose title comes from the level's format. */
export function levelUnit(level: Level, paper: Paper, part: number, instructions: string, rest: Partial<Unit>): Unit {
  const spec = requirePart(level, paper, part)
  return { paper, part, title: spec.title, instructions, passages: [], questions: [], clips: [], writing: [], ...rest }
}

/** A recording script. Each line is spoken by one voice (0–4). */
export function clip(id: string, lines: [number, string][]): Clip {
  return { id, lines: lines.map(([voice, text]) => ({ voice, text })) }
}

/** One bundled Speaking photograph per file, numbered from 1, in the level's demo folder. */
export function demoPhoto(level: Level, number: number): Media {
  return { url: demoMediaPath(level, 'photo-' + number + '.webp'), duration: 0 }
}

/** Number questions from the first number of the part. Answer keys are option letters or accepted words. */
export type Row = {
  prompt: string; choices?: string[]; answers: string[]; evidence: string; explanation: string
  skill: string; drill: string; distractors?: string; stem?: string; clip?: string; partial?: string[]
}
export function rows(level: Level, paper: Paper, part: number, items: Row[]): Question[] {
  const { first } = requirePart(level, paper, part)
  return items.map((row, index) => {
    const item = question(first + index, row.prompt, row.choices ?? [], row.answers, row.evidence, row.explanation,
      row.skill, row.drill, { ...(row.stem ? { stem: row.stem } : {}), ...(row.clip ? { clip: row.clip } : {}) }, row.distractors ?? '')
    if (row.partial) item.key.partial = row.partial
    return item
  })
}
