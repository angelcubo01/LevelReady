import type { Clip, Media, Paper, Question, Unit, WritingTask, SpeakingPrompt, Turn } from './exam'
import { requirePart, levelOf, clipIndex, type Level, type PartSpec } from './levels'
import { commonBrief, judgeBrief, objectiveBrief, partnerBrief, promptVersion, schemaName, speakingAssessmentBrief, speakingBrief, writingAssessmentBrief, writingBrief } from './ai-briefs'
import { AppError } from './db'

// Level-aware checks for B1 and C1. B2 keeps its own checks in ai.ts.
// Every rule is read from the level's part specification, so no number in
// here belongs to one exam.

export type Objective = {
  instructions: string
  passages: { label: string; text: string }[]
  clips: Clip[]
  questions: { prompt: string; options: { id: string; text: string }[]; stem: string; clip: string; answers: string[]; partial: string[]; evidence: string; explanation: string; distractors: string; skill: string; drill: string; cue: string }[]
}

const normal = (text: string) => text.toLowerCase().trim().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
const tokens = (text: string): string[] => normal(text).match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? []

/** Checks the draft against the part's format. A failure asks for a revision with the reason. */
export function verifyLevel(level: Level, spec: PartSpec, draft: Objective) {
  let question = ''
  const check = (condition: unknown, detail: string) => {
    if (!condition) throw new AppError(422, 'This part needs revision. ' + question + detail, 'validation')
  }
  const { questions: count, first, options, kind } = spec
  check(draft.questions.length === count, 'The question count is incorrect.')
  check(draft.clips.length === (spec.clips ?? 0), 'The recording count is incorrect.')
  const ids = new Set(draft.clips.map(item => item.id))
  check(ids.size === draft.clips.length && draft.clips.every(clip => clip.id.trim()), 'Recordings must have unique IDs.')
  const passage = draft.passages.map(item => item.text).join(' ')
  if (spec.gaps) {
    for (let index = 0; index < count; index++) check(passage.includes('{{' + (first + index) + '}}'), 'A numbered gap is missing.')
  }
  if (spec.passageWords) {
    const [least, most] = spec.passageWords
    const words = tokens(passage).length
    check(words >= least && words <= most, 'The passage length is incorrect.')
  }
  for (const clip of draft.clips) {
    const words = tokens(clip.lines.map(line => line.text).join(' ')).length
    const range = spec.clipWords ?? [1, Number.MAX_SAFE_INTEGER]
    const voices = spec.voicesUpTo ? spec.voices ?? 2 : spec.voices ?? 1
    check(words >= range[0] && words <= range[1] && clip.lines.every(line => Number.isInteger(line.voice) && line.voice >= 0 && line.voice < 5), 'The script length or speaker count is incorrect.')
    check(clip.lines.every(line => line.text.trim()), 'A spoken line is empty.')
    const used = new Set(clip.lines.map(line => line.voice)).size
    check(spec.voicesUpTo ? used <= voices : used === voices, 'Use a consistent voice for each speaker.')
  }
  if (spec.distinctSpeakers) check(new Set(draft.clips.map(clip => clip.lines[0]?.voice)).size === draft.clips.length, 'The speakers must sound distinct.')
  if (spec.kind === 'five-speakers' || spec.kind === 'dual-matching') {
    check(new Set(draft.clips.map(clip => comparableScript(clip))).size === draft.clips.length, 'A recording script was reused. Give each clip a distinct situation.')
  }
  for (const [index, item] of draft.questions.entries()) {
    question = 'Question ' + (first + index) + '. '
    if (options) check(item.options.length === options && new Set(item.options.map(option => option.id)).size === options, 'A question has invalid options.')
    check(item.answers.length > 0 && item.answers.every(answer => answer.trim().length > 0) && item.evidence.trim().length > 2, 'The answer key or evidence is missing.')
    if (options) check(item.answers.length === 1 && item.options.some(option => option.id === item.answers[0]), 'A multiple-choice question has more than one answer.')
    if (kind === 'word-formation') check(item.stem, 'The root word is missing.')
    if (kind === 'open-cloze' || kind === 'word-formation') check(item.answers.every(answer => tokens(answer).length === 1), 'The gap must accept a single valid word.')
    if (kind === 'transformation') {
      check(item.prompt.includes('{{' + (first + index) + '}}') && item.stem && item.partial.length === 2, 'A transformation is incomplete.')
      const [least, most] = spec.answerWords ?? [2, 5]
      check(item.answers.every(answer => { const words = tokens(answer).length; return words >= least && words <= most && tokens(answer).includes(normal(item.stem)) }), 'A transformation breaks the ' + least + '–' + most + ' word rule.')
    }
    if (spec.clipOf && spec.clipOf !== 'shared') {
      const expected = draft.clips[clipIndex(spec, index)]?.id
      check(item.clip === expected, 'The question refers to the wrong recording.')
    }
    if (kind === 'gap-fill') check((item.prompt.match(/_{3,}/g) ?? []).length === 1, 'Use one blank per sentence.')
    if (spec.paper === 'listening') {
      const clip = draft.clips.find(clip => clip.id === item.clip)
      const cue = comparableText(item.cue || item.evidence)
      check(cue && clip && clip.lines.some(line => (' ' + comparableText(line.text) + ' ').includes(' ' + cue + ' ')), 'A Listening answer has no matching cue in the script.')
    }
  }
  question = ''
  // Matching parts: every statement has its own answer, and every question uses the same list.
  if (spec.shared && spec.distinct === true) {
    check(new Set(draft.questions.map(item => item.answers[0])).size === draft.questions.length, 'Matching answers are repeated.')
  }
  if (spec.shared) {
    const list = JSON.stringify(draft.questions[0]?.options)
    check(draft.questions.every(item => JSON.stringify(item.options) === list), 'All questions must use the same options.')
  }
}

function comparableScript(clip: Clip) { return tokens(clip.lines.map(line => line.text).join(' ')).join(' ') }
function comparableText(value: string) { return tokens(value).join(' ') }

/** Builds the objective part prompt for a level from its format. */
export function objectiveInstructions(level: Level, spec: PartSpec) {
  return [
    commonBrief(level),
    objectiveBrief(level, spec),
    'Always provide non-empty evidence for every question. For transformations use the completed second sentence. For Listening copy a short exact quote from one line into cue and evidence. For open cloze use tightly constrained grammar and include acceptable alternatives. Make every matching item uniquely supported by its source.',
    'First write the source material, then questions. Give concise exam instructions with the genre or situation and answer format. Do not tell students to use a separate answer sheet. Number visible gaps starting with firstNumber. Evidence and cue must be verbatim contiguous spans in the text or audio. Listening cue must be inside one spoken line of the referenced clip. For questions with options, answers must be option IDs, not option text. Keep the English how-to-improve drill specific to the tested skill.',
  ].join('\n')
}

export function levelWritingInstructions(level: Level, spec: PartSpec) {
  return commonBrief(level) + '\n' + writingBrief(level, spec)
}
export function levelSpeakingInstructions(level: Level, spec: PartSpec) {
  return commonBrief(level) + '\n' + speakingBrief(level, spec)
}
export function levelJudgeInstructions(level: Level) { return judgeBrief(level) }

export function levelModelPrompt(level: Level) { return promptVersion(level) }
export function levelSchemaName(level: Level, name: string) { return schemaName(level, name) }

export function partnerInstruction(level: Level, longTurn: boolean) { return partnerBrief(level, longTurn) }
export function examLabel(level: Level) { return levelOf(level).exam }
export function speakingCriteria(level: Level) { return levelOf(level).speakingCriteria }

export type { Media, Question, Unit, WritingTask, SpeakingPrompt, Turn, Paper }
export { requirePart }

/** Restores unambiguous formatting before validation. It never infers a new answer. */
export function normalizeLevel(level: Level, spec: PartSpec, draft: Objective) {
  const gap = /\{\{\s*(\d+)\s*\}\}/g
  for (const passage of draft.passages) passage.text = passage.text.replace(gap, '{{$1}}')
  const passage = draft.passages.map(section => section.text).join(' ')
  for (const [index, item] of draft.questions.entries()) {
    item.answers = [...new Set(item.answers.map(answer => answer.trim()).filter(Boolean))]
    item.stem = item.stem.trim()
    item.prompt = item.prompt.replace(gap, '{{$1}}')
    item.evidence = item.evidence.trim()
    if (item.options.length) item.answers = item.answers.map(answer => item.options.find(option => normal(option.id) === normal(answer))?.id ?? answer)
    const marker = '{{' + (spec.first + index) + '}}'
    if (spec.gaps && spec.kind !== 'gapped-text' && item.evidence.length < 3 && passage.includes(marker)) {
      const answer = spec.options ? item.options.find(option => option.id === item.answers[0])?.text : item.answers[0]
      const [before, after] = passage.split(marker)
      if (answer) item.evidence = before.split(/\s+/).slice(-6).join(' ') + answer + after.split(/\s+/).slice(0, 6).join(' ')
    }
    if (spec.kind === 'transformation') {
      if (!item.prompt.includes(marker)) item.prompt = item.prompt.replace(/_{3,}/, marker)
      if (!item.evidence && item.answers[0]) item.evidence = item.prompt.replace(marker, item.answers[0])
    }
    if (spec.paper !== 'listening') continue
    if (spec.kind === 'gap-fill') item.prompt = item.prompt.replace(marker, '______').replace(/\.{4,}|…{2,}/g, '______')
    const clip = draft.clips[clipIndex(spec, index)]
    if (!clip) continue
    const cue = [item.cue, item.evidence, ...(spec.kind === 'gap-fill' ? item.answers : [])].find(value =>
      comparableText(value) && clip.lines.some(line => (' ' + comparableText(line.text) + ' ').includes(' ' + comparableText(value) + ' ')))
    if (cue) {
      item.clip = clip.id
      item.cue = cue
      if (!item.evidence) item.evidence = cue
    }
  }
}

import { z } from 'zod'

// Feedback schemas for B1 and C1: their criteria, bands and part notes.
const bandSchema = z.union([z.literal(0), z.literal(0.5), z.literal(1), z.literal(1.5), z.literal(2), z.literal(2.5), z.literal(3), z.literal(3.5), z.literal(4), z.literal(4.5), z.literal(5)]).nullable()
export function speakingFeedbackFor(names: readonly string[]) {
  const band = z.object({ score: bandSchema, evidence: z.string(), advice: z.string() }).strict()
  return z.object({
    summary: z.string(), strengths: z.array(z.string()), priority: z.string(), exercise: z.string(), revision: z.string(),
    criteria: z.object(Object.fromEntries(names.map(name => [name, band]))).strict(),
    partNotes: z.array(z.object({ part: z.number(), evidence: z.string(), strength: z.string(), priority: z.string(), exercise: z.string() }).strict()),
  }).strict()
}
export function speakingAssessmentInstructions(level: Level) {
  return levelSpeakingAssessment(level)
}
export function levelWritingFeedbackInstructions(level: Level) {
  return writingAssessmentBrief(level)
}
export function levelSpeakingAssessment(level: Level) {
  return speakingAssessmentBrief(level)
}
