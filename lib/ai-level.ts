import type { Clip, Media, ObjectiveNotes, Paper, Question, Unit, WritingTask, SpeakingPrompt, Turn } from './exam'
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
  questions: (ObjectiveNotes & { prompt: string; options: { id: string; text: string }[]; stem: string; clip: string; answers: string[]; partial: string[]; evidence: string; cue: string; spanish?: ObjectiveNotes })[]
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
    check(words >= range[0] && words <= range[1], 'The script has ' + words + ' spoken words but must have ' + range[0] + '–' + range[1] + (words < range[0] ? '. Make it longer with more concrete detail.' : '. Shorten it.'))
    check(clip.lines.every(line => Number.isInteger(line.voice) && line.voice >= 0 && line.voice < 5), 'Voice indexes must be whole numbers from 0 to 4.')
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
    if (spec.shared) check(!isRangeHeading(item.prompt) && item.prompt.trim().length > 15, 'Each matching question needs its own statement, not just a range of numbers.')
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
    if (kind === 'gap-fill') {
      const blanks = (item.prompt.match(/_{3,}/g) ?? []).length
      check(blanks === 1, blanks ? 'The sentence has ' + blanks + ' blanks. Use exactly one ______ per sentence.' : 'The sentence has no blank. Replace the missing words with ______.')
    }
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
    'First write the source material, then questions. Give concise exam instructions with the genre or situation and answer format. Do not tell students to use a separate answer sheet. Number visible gaps starting with firstNumber. For matching questions, prompt is the full statement the student must match (never a range like "Questions 43–52"); put the range only in instructions. Evidence and cue must be verbatim contiguous spans in the text or audio. Listening cue must be inside one spoken line of the referenced clip. For questions with options, answers must be option IDs, not option text. Keep the English how-to-improve drill specific to the tested skill.',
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

const BLANK = '______'
/**
 * Listening sentence completion shows exactly one ______ per sentence. Models write the gap in many
 * ways ({{9}}, [ ], ____, ..., two gaps in a row, or the answer left in the sentence), so unify them.
 * It never changes the answer key.
 */
export function singleBlank(prompt: string, answers: string[]) {
  let text = prompt.replace(/\{\{\s*\d*\s*\}\}/g, BLANK).replace(/\[\s*(?:\.{2,}|…|_+|gap|blank|\?+)?\s*\]/gi, BLANK).replace(/_{2,}/g, BLANK)
  if (!text.includes(BLANK)) text = text.replace(/\.{3,}|…+/g, BLANK)
  if (!text.includes(BLANK)) {
    const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    for (const answer of [...answers].sort((a, b) => b.length - a.length)) {
      if (!answer.trim()) continue
      const found = new RegExp('(?<![\\w])' + escape(answer.trim()) + '(?![\\w])', 'i')
      if (found.test(text)) { text = text.replace(found, BLANK); break }
    }
  }
  return text.replace(/______(?:[\s,/–-]+______)+/g, BLANK)
}

/**
 * Models put the correct choice in position A far too often (a stored exam had every key as A).
 * Shuffle each question's own options and relabel the answer keys to match. Only the label moves,
 * the option text and the meaning of the key stay the same. Shared lists (matching) are left alone.
 */
type Notes = { explanation: string; distractors: string; drill: string }
type Shufflable = { options: { id: string; text: string }[]; answers: string[]; spanish?: Notes & { skill?: string } } & Notes

const ENGLISH_VERB_AFTER_A = /^\s+(?:and|or|nor|is|are|was|were|does|do|did|has|have|had|can|cannot|could|would|may|might|must|should|not|never|also|only|just|\w+ly|\w+[^s\W]s|\w+ed)\b/i
const SPANISH_NOT_A_LABEL = /^\s+(?:diferencia|pesar|partir|veces|menudo|continuaci[oó]n|trav[eé]s|causa|medida|cambio|primera|simple|fin|favor|punto|largo|corto|lo|la|los|las|su|sus|un|una|unos|unas|ese|esa|esos|esas|este|esta|estos|estas|mi|tu|quien|[eé]l|ella)\b/i

/**
 * Rewrites standalone option letters in a note after the options were reordered.
 * Returns null when a bare "A" could be the article or preposition rather than a label.
 */
export function relabelNote(text: string, map: Map<string, string>, spanish: boolean): string | null {
  let ambiguous = false
  const result = text.replace(/(?<![\w'’-])([A-H])(?![\w'’-])/g, (match, letter: string, offset: number) => {
    if (letter === 'A') {
      const before = text.slice(0, offset)
      const after = text.slice(offset + 1)
      const label = /^\s*(?:[,.;:)]|$)/.test(after) ||
        /(?:option|options|answer|letter|choice|opci[oó]n|opciones|respuesta|letra)\s+$/i.test(before) ||
        /\b[A-H](?:,|\s+(?:and|or|y|o|ni|nor|&))\s+$/.test(before) ||
        (spanish ? !SPANISH_NOT_A_LABEL.test(after) : ENGLISH_VERB_AFTER_A.test(after))
      if (!label) {
        if (spanish) return match
        ambiguous = true
        return match
      }
    }
    return map.get(letter) ?? match
  })
  return ambiguous ? null : result
}

export function shuffleOptionOrder(draft: { questions: Shufflable[] }) {
  for (const item of draft.questions) {
    if (item.options.length < 2) continue
    const order = item.options.map((_, index) => index)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    const letters = item.options.map((_, index) => String.fromCharCode(65 + index))
    const relabel = new Map<string, string>()
    order.forEach((from, to) => relabel.set(item.options[from].id, letters[to]))
    // Notes name options by letter, so they must move with the options or be left untouched.
    const fields = ['explanation', 'distractors', 'drill'] as const
    const english = fields.map(field => relabelNote(item[field] ?? '', relabel, false))
    const spanish = item.spanish ? fields.map(field => relabelNote(item.spanish![field] ?? '', relabel, true)) : []
    if (english.includes(null) || spanish.includes(null)) continue
    fields.forEach((field, index) => { item[field] = english[index]! })
    if (item.spanish) fields.forEach((field, index) => { item.spanish![field] = spanish[index]! })
    item.options = order.map((from, to) => ({ ...item.options[from], id: letters[to] }))
    item.answers = item.answers.map(answer => relabel.get(answer) ?? answer)
  }
}

/** "Questions 43–52" or "Question 9" with nothing else: a heading, not a statement to answer. */
export function isRangeHeading(text: string) {
  return /^\s*questions?\s+\d+\s*(?:[–-]\s*\d+\s*)?\.?\s*$/i.test(text)
}

/** A monologue has one voice: a stray second index would fail the check and sound like a new person. */
export function tidyVoices(clips: { lines: { voice: number; text: string }[] }[], oneVoice: boolean) {
  for (const clip of clips) {
    for (const line of clip.lines) line.voice = Number.isFinite(line.voice) ? Math.abs(Math.round(line.voice)) % 5 : 0
    if (oneVoice && clip.lines.length) { const voice = clip.lines[0].voice; for (const line of clip.lines) line.voice = voice }
  }
}

/** Restores unambiguous formatting before validation. It never infers a new answer. */
export function normalizeLevel(level: Level, spec: PartSpec, draft: Objective) {
  const gap = /\{\{\s*(\d+)\s*\}\}/g
  for (const passage of draft.passages) passage.text = passage.text.replace(gap, '{{$1}}')
  const passage = draft.passages.map(section => section.text).join(' ')
  if (spec.paper === 'listening') tidyVoices(draft.clips, Boolean(spec.voices === 1 && !spec.voicesUpTo))
  for (const [index, item] of draft.questions.entries()) {
    item.answers = [...new Set(item.answers.map(answer => answer.trim()).filter(Boolean))]
    item.stem = item.stem.trim()
    // A bare range such as "Questions 43–52" is a heading, not the statement. The statement is in stem, so move it into the prompt.
    if (spec.shared && isRangeHeading(item.prompt) && item.stem) {
      item.prompt = item.stem
      item.stem = ''
    }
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
    if (spec.kind === 'gap-fill') item.prompt = singleBlank(item.prompt, item.answers)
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
