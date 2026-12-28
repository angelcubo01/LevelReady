import type { Paper, Score, Skill } from './exam'

// One record per exam level. Everything that used to assume B2 First (part
// order, question counts, marks, timings, scales, Speaking phases) reads from
// here. The part `kind` describes the task, so code never has to infer the
// format from a part number.
export type Level = 'b1' | 'b2' | 'c1'
export const LEVEL_IDS: readonly Level[] = ['b1', 'b2', 'c1']
export const DEFAULT_LEVEL: Level = 'b2'
export const isLevel = (value: unknown): value is Level => LEVEL_IDS.includes(value as Level)

export type ObjectiveKind =
  | 'short-texts' | 'people-matching' | 'mc-cloze' | 'open-cloze' | 'word-formation' | 'transformation'
  | 'mc-text' | 'gapped-text' | 'cross-text' | 'multi-matching'
  | 'short-extracts' | 'short-dialogues' | 'paired-extracts' | 'gap-fill' | 'interview-mc' | 'five-speakers' | 'dual-matching'
export type WritingKind = 'essay' | 'email' | 'writing-choice'
export type SpeakingKind = 'interview' | 'photo-describe' | 'photo-compare' | 'photo-choose' | 'collaborative' | 'discussion'
export type PartKind = ObjectiveKind | WritingKind | SpeakingKind

type Range = readonly [number, number]
/** How each question finds its recording: one each, two per clip, a single shared clip, or speakers in rotation. */
export type ClipMapping = 'each' | 'pair' | 'shared' | 'cycle'

export type PartSpec = {
  paper: Paper; part: number; kind: PartKind; title: string; task: string; minutes: number
  /** Objective parts. Zero for Writing and Speaking. */
  questions: number; first: number; marks: number
  /** Options per question. Zero means the candidate writes the answer. */
  options: number
  /** Every question uses one option list (matching and gapped texts). */
  shared?: boolean
  /** Answers must not repeat. A number limits that rule to consecutive groups of this size. */
  distinct?: true | number
  /** Numbered {{n}} gaps inside the passage. */
  gaps?: boolean
  passages?: Range; passageWords?: Range; promptWords?: Range
  clips?: number; clipWords?: Range; clipOf?: ClipMapping
  /** Exact speaker count per recording, or the maximum when `voicesUpTo` is set. */
  voices?: number; voicesUpTo?: boolean
  /** Five monologues need five distinct voices. */
  distinctSpeakers?: boolean
  answerWords?: Range
  writing?: { tasks: number; words: Range; genres: readonly string[] }
  speaking?: { photos?: number; ideas?: number; prompts?: number; seconds: readonly number[] }
  skill?: Skill
  /** Subjects assigned before generation: independent items get one subject each. */
  topics: number
}

export type PaperSpec = { label: string; short: string; minutes: number; description: string; parts: PartSpec[] }

export type LevelSpec = {
  id: Level; code: 'B1' | 'B2' | 'C1'; exam: string; examLong: string
  papers: Record<Paper, PaperSpec>
  skills: Skill[]; skillMax: Partial<Record<Skill, number>>
  anchors: Partial<Record<Skill, number[]>>
  /** Lowest reportable score, then the level-below, level and grade A boundaries. */
  scalePoints: readonly [number, number, number, number]; scaleTop: number
  grades: readonly (readonly [number, string])[]; belowGrade: string
  writingWords: Range; writingLabel: string
  speakingCriteria: readonly string[]; speakingWeights: Record<string, number>; speakingMax: number
  /** Columns and rows of the bundled demo photo sheet. */
  photoGrid: readonly [number, number]
  /** Short description of the candidate, used in generation, marking and voice prompts. */
  candidate: string
  /** Recorded speech: a multiplier on each voice's base rate, and the pause between speakers in seconds. */
  speech: { pace: number; gap: number }
}

type Draft = Omit<PartSpec, 'paper' | 'part' | 'marks' | 'first' | 'options' | 'questions' | 'topics'> &
  Partial<Pick<PartSpec, 'marks' | 'options' | 'questions' | 'topics'>>

// Question numbers continue across the parts of a paper.
function paper(id: Paper, label: string, short: string, description: string, parts: Draft[]): PaperSpec {
  let next = 1
  const specs = parts.map((draft, index): PartSpec => {
    const questions = draft.questions ?? 0
    const spec: PartSpec = { marks: 1, options: 0, topics: 1, ...draft, questions, paper: id, part: index + 1, first: questions ? next : 0 }
    next += questions
    return spec
  })
  return { label, short, description, minutes: specs.reduce((sum, item) => sum + item.minutes, 0), parts: specs }
}

const writingCopy = { short: 'Writing', description: 'Structure and style' }
const listeningCopy = { short: 'Listening', description: 'Listening comprehension' }
const speakingCopy = { short: 'Speaking', description: 'Conversation and pronunciation' }
const standardSpeaking = ['Grammar and Vocabulary', 'Discourse Management', 'Pronunciation', 'Interactive Communication', 'Global Achievement'] as const

const b2: LevelSpec = {
  id: 'b2', code: 'B2', exam: 'B2 First', examLong: 'Cambridge B2 First',
  papers: {
    reading: paper('reading', 'Reading & Use of English', 'Reading', 'Reading, grammar and vocabulary', [
      { kind: 'mc-cloze', title: 'Multiple-choice cloze', task: 'Choose the missing word from four options.', minutes: 8, questions: 8, options: 4, gaps: true, passages: [1, 1], passageWords: [115, 245], skill: 'Reading' },
      { kind: 'open-cloze', title: 'Open cloze', task: 'Fill each gap with one word.', minutes: 8, questions: 8, gaps: true, passages: [1, 1], passageWords: [115, 245], skill: 'Use of English' },
      { kind: 'word-formation', title: 'Word formation', task: 'Change a word to fit the sentence.', minutes: 8, questions: 8, gaps: true, passages: [1, 1], passageWords: [115, 245], skill: 'Use of English' },
      { kind: 'transformation', title: 'Key word transformations', task: 'Rewrite each sentence using the key word.', minutes: 10, questions: 6, marks: 2, answerWords: [2, 5], passages: [0, 0], skill: 'Use of English', topics: 6 },
      { kind: 'mc-text', title: 'Multiple choice', task: 'Read a passage and choose the best answer.', minutes: 13, questions: 6, marks: 2, options: 4, passages: [1, 1], passageWords: [425, 730], skill: 'Reading' },
      { kind: 'gapped-text', title: 'Gapped text', task: 'Put the missing sentences back into a text.', minutes: 13, questions: 6, marks: 2, options: 7, shared: true, distinct: true, gaps: true, passages: [1, 1], passageWords: [285, 710], skill: 'Reading' },
      { kind: 'multi-matching', title: 'Multiple matching', task: 'Match each statement to a section of the text.', minutes: 15, questions: 10, options: 0, shared: true, passages: [4, 6], passageWords: [400, 740], skill: 'Reading' },
    ]),
    writing: paper('writing', 'Writing', writingCopy.short, writingCopy.description, [
      { kind: 'essay', title: 'Essay', task: 'Use the notes to write an essay.', minutes: 40, writing: { tasks: 1, words: [140, 190], genres: ['Essay'] }, skill: 'Writing' },
      { kind: 'writing-choice', title: 'Choice of task', task: 'Choose one of three tasks and write your response.', minutes: 40, writing: { tasks: 3, words: [140, 190], genres: ['Article', 'Email', 'Letter', 'Report', 'Review'] }, skill: 'Writing', topics: 3 },
    ]),
    listening: paper('listening', 'Listening', listeningCopy.short, listeningCopy.description, [
      { kind: 'short-extracts', title: 'Short extracts', task: 'Answer a question about each short recording.', minutes: 10, questions: 8, options: 3, clips: 8, clipOf: 'each', clipWords: [52, 94], voices: 2, voicesUpTo: true, skill: 'Listening', topics: 8 },
      { kind: 'gap-fill', title: 'Sentence completion', task: 'Listen to a talk and fill in the missing words.', minutes: 10, questions: 10, clips: 1, clipOf: 'shared', clipWords: [390, 590], voices: 1, answerWords: [1, 3], skill: 'Listening' },
      { kind: 'five-speakers', title: 'Multiple matching', task: 'Match five speakers to their statements.', minutes: 9, questions: 5, options: 8, shared: true, distinct: true, clips: 5, clipOf: 'each', clipWords: [52, 94], voices: 1, distinctSpeakers: true, skill: 'Listening' },
      { kind: 'interview-mc', title: 'Interview', task: 'Listen to an interview and choose the best answers.', minutes: 11, questions: 7, options: 3, clips: 1, clipOf: 'shared', clipWords: [390, 590], voices: 2, skill: 'Listening' },
    ]),
    speaking: paper('speaking', 'Speaking', speakingCopy.short, speakingCopy.description, [
      { kind: 'interview', title: 'Interview', task: 'Answer questions about yourself.', minutes: 2, speaking: { prompts: 4, seconds: [27] }, topics: 4 },
      { kind: 'photo-compare', title: 'Comparing photographs', task: 'Compare two photos and respond to your partner.', minutes: 4, speaking: { photos: 4, seconds: [60, 60, 30] }, topics: 2 },
      { kind: 'collaborative', title: 'Collaborative task', task: 'Discuss ideas with a partner and reach a decision.', minutes: 4, speaking: { ideas: 5, seconds: [15, 120, 60] } },
      { kind: 'discussion', title: 'Discussion', task: 'Explain your views in a longer discussion.', minutes: 4, speaking: { prompts: 4, seconds: [53] } },
    ]),
  },
  skills: ['Reading', 'Use of English', 'Writing', 'Listening', 'Speaking'],
  skillMax: { Reading: 42, 'Use of English': 28, Writing: 40, Listening: 30, Speaking: 60 },
  // Published B2 First practice-test anchors, ordered by practice marks.
  anchors: { Reading: [10, 16, 24, 37], 'Use of English': [7, 11, 18, 24], Writing: [10, 16, 24, 34], Listening: [8, 12, 18, 27], Speaking: [14, 24, 36, 54] },
  scalePoints: [122, 140, 160, 180], scaleTop: 190,
  grades: [[180, 'Grade A · C1'], [173, 'Grade B · B2'], [160, 'Grade C · B2'], [140, 'B1']], belowGrade: 'Below B1',
  writingWords: [140, 190], writingLabel: '140–190 words',
  speakingCriteria: standardSpeaking,
  speakingWeights: { 'Grammar and Vocabulary': 2, 'Discourse Management': 2, Pronunciation: 2, 'Interactive Communication': 2, 'Global Achievement': 4 },
  speakingMax: 60, photoGrid: [2, 2],
  candidate: 'an upper-intermediate (CEFR B2) adult learner of English',
  speech: { pace: 1, gap: 0.22 },
}

const b1: LevelSpec = {
  id: 'b1', code: 'B1', exam: 'B1 Preliminary', examLong: 'Cambridge B1 Preliminary',
  papers: {
    reading: paper('reading', 'Reading', 'Reading', 'Reading for detail, gist and opinion', [
      { kind: 'short-texts', title: 'Short texts', task: 'Read five short messages and choose what each one says.', minutes: 5, questions: 5, options: 3, passages: [0, 0], promptWords: [12, 60], skill: 'Reading', topics: 5 },
      { kind: 'people-matching', title: 'Matching', task: 'Match five people with the text that suits each one best.', minutes: 8, questions: 5, options: 8, shared: true, distinct: true, passages: [8, 8], passageWords: [280, 640], promptWords: [22, 70], skill: 'Reading' },
      { kind: 'mc-text', title: 'Long text', task: 'Read a longer text and choose the best answer.', minutes: 9, questions: 5, options: 4, passages: [1, 1], passageWords: [280, 460], skill: 'Reading' },
      { kind: 'gapped-text', title: 'Gapped text', task: 'Put five missing sentences back into a text.', minutes: 9, questions: 5, options: 8, shared: true, distinct: true, gaps: true, passages: [1, 1], passageWords: [250, 430], skill: 'Reading' },
      { kind: 'mc-cloze', title: 'Multiple-choice cloze', task: 'Choose the missing word from four options.', minutes: 7, questions: 6, options: 4, gaps: true, passages: [1, 1], passageWords: [90, 190], skill: 'Reading' },
      { kind: 'open-cloze', title: 'Open cloze', task: 'Fill each gap with one word.', minutes: 7, questions: 6, gaps: true, passages: [1, 1], passageWords: [90, 190], skill: 'Reading' },
    ]),
    writing: paper('writing', 'Writing', writingCopy.short, writingCopy.description, [
      { kind: 'email', title: 'Email', task: 'Reply to an email using the notes.', minutes: 22, writing: { tasks: 1, words: [80, 120], genres: ['Email'] }, skill: 'Writing' },
      { kind: 'writing-choice', title: 'Article or story', task: 'Choose an article or a story and write your response.', minutes: 23, writing: { tasks: 2, words: [80, 120], genres: ['Article', 'Story'] }, skill: 'Writing', topics: 2 },
    ]),
    listening: paper('listening', 'Listening', listeningCopy.short, listeningCopy.description, [
      { kind: 'short-extracts', title: 'Short extracts', task: 'Answer a question about each short recording.', minutes: 7, questions: 7, options: 3, clips: 7, clipOf: 'each', clipWords: [40, 95], voices: 2, voicesUpTo: true, skill: 'Listening', topics: 7 },
      { kind: 'short-dialogues', title: 'Short conversations', task: 'Listen to six conversations and choose the best answer.', minutes: 7, questions: 6, options: 3, clips: 6, clipOf: 'each', clipWords: [50, 110], voices: 2, skill: 'Listening', topics: 6 },
      { kind: 'gap-fill', title: 'Gap fill', task: 'Listen to a talk and complete the notes.', minutes: 8, questions: 6, clips: 1, clipOf: 'shared', clipWords: [240, 420], voices: 1, answerWords: [1, 3], skill: 'Listening' },
      { kind: 'interview-mc', title: 'Interview', task: 'Listen to an interview and choose the best answers.', minutes: 8, questions: 6, options: 3, clips: 1, clipOf: 'shared', clipWords: [320, 540], voices: 2, skill: 'Listening' },
    ]),
    speaking: paper('speaking', 'Speaking', speakingCopy.short, speakingCopy.description, [
      { kind: 'interview', title: 'Interview', task: 'Answer questions about yourself.', minutes: 2, speaking: { prompts: 4, seconds: [25] }, topics: 4 },
      { kind: 'photo-describe', title: 'Describing a photograph', task: 'Describe a photo, then listen to your partner describe theirs.', minutes: 3, speaking: { photos: 2, seconds: [60, 60] }, topics: 2 },
      { kind: 'collaborative', title: 'Collaborative task', task: 'Talk about a situation with your partner and decide together.', minutes: 4, speaking: { ideas: 5, seconds: [15, 90, 60] } },
      { kind: 'discussion', title: 'Discussion', task: 'Talk about your likes, habits and opinions.', minutes: 3, speaking: { prompts: 4, seconds: [45] } },
    ]),
  },
  skills: ['Reading', 'Writing', 'Listening', 'Speaking'],
  skillMax: { Reading: 32, Writing: 40, Listening: 25, Speaking: 30 },
  // Practice estimates for the B1 Preliminary scale. They are not an official conversion table.
  anchors: { Reading: [8, 13, 23, 29], Writing: [8, 16, 24, 34], Listening: [6, 11, 18, 23], Speaking: [7, 12, 18, 27] },
  scalePoints: [102, 120, 140, 160], scaleTop: 170,
  grades: [[160, 'Grade A · B2'], [153, 'Grade B · B1'], [140, 'Grade C · B1'], [120, 'A2']], belowGrade: 'Below A2',
  writingWords: [80, 120], writingLabel: 'about 100 words',
  speakingCriteria: standardSpeaking,
  speakingWeights: { 'Grammar and Vocabulary': 1, 'Discourse Management': 1, Pronunciation: 1, 'Interactive Communication': 1, 'Global Achievement': 2 },
  speakingMax: 30, photoGrid: [2, 1],
  candidate: 'an intermediate (CEFR B1) adult learner of English',
  speech: { pace: 0.82, gap: 0.4 },
}

const c1: LevelSpec = {
  id: 'c1', code: 'C1', exam: 'C1 Advanced', examLong: 'Cambridge C1 Advanced',
  papers: {
    reading: paper('reading', 'Reading & Use of English', 'Reading', 'Advanced reading, grammar and vocabulary', [
      { kind: 'mc-cloze', title: 'Multiple-choice cloze', task: 'Choose the missing word from four options.', minutes: 8, questions: 8, options: 4, gaps: true, passages: [1, 1], passageWords: [150, 270], skill: 'Reading' },
      { kind: 'open-cloze', title: 'Open cloze', task: 'Fill each gap with one word.', minutes: 8, questions: 8, gaps: true, passages: [1, 1], passageWords: [150, 270], skill: 'Use of English' },
      { kind: 'word-formation', title: 'Word formation', task: 'Change a word to fit the sentence.', minutes: 9, questions: 8, gaps: true, passages: [1, 1], passageWords: [150, 270], skill: 'Use of English' },
      { kind: 'transformation', title: 'Key word transformations', task: 'Rewrite each sentence in three to six words using the key word.', minutes: 12, questions: 6, marks: 2, answerWords: [3, 6], passages: [0, 0], skill: 'Use of English', topics: 6 },
      { kind: 'mc-text', title: 'Multiple choice', task: 'Read a long text and choose the best answer.', minutes: 15, questions: 6, marks: 2, options: 4, passages: [1, 1], passageWords: [580, 880], skill: 'Reading' },
      { kind: 'cross-text', title: 'Cross-text multiple matching', task: 'Compare the opinions of four writers.', minutes: 12, questions: 4, marks: 2, options: 4, shared: true, passages: [4, 4], passageWords: [460, 820], skill: 'Reading' },
      { kind: 'gapped-text', title: 'Gapped text', task: 'Put the missing paragraphs back into a text.', minutes: 14, questions: 6, marks: 2, options: 7, shared: true, distinct: true, gaps: true, passages: [1, 1], passageWords: [480, 880], skill: 'Reading' },
      { kind: 'multi-matching', title: 'Multiple matching', task: 'Match each statement to a section of the text.', minutes: 12, questions: 10, options: 0, shared: true, passages: [4, 6], passageWords: [520, 880], skill: 'Reading' },
    ]),
    writing: paper('writing', 'Writing', writingCopy.short, writingCopy.description, [
      { kind: 'essay', title: 'Essay', task: 'Discuss two of the three points in an essay.', minutes: 45, writing: { tasks: 1, words: [220, 260], genres: ['Essay'] }, skill: 'Writing' },
      { kind: 'writing-choice', title: 'Choice of task', task: 'Choose one of three tasks and write your response.', minutes: 45, writing: { tasks: 3, words: [220, 260], genres: ['Email', 'Letter', 'Proposal', 'Report', 'Review'] }, skill: 'Writing', topics: 3 },
    ]),
    listening: paper('listening', 'Listening', listeningCopy.short, listeningCopy.description, [
      { kind: 'paired-extracts', title: 'Short extracts', task: 'Answer two questions about each of three conversations.', minutes: 9, questions: 6, options: 3, clips: 3, clipOf: 'pair', clipWords: [130, 240], voices: 2, skill: 'Listening', topics: 3 },
      { kind: 'gap-fill', title: 'Sentence completion', task: 'Listen to a talk and complete the sentences.', minutes: 10, questions: 8, clips: 1, clipOf: 'shared', clipWords: [420, 640], voices: 1, answerWords: [1, 3], skill: 'Listening' },
      { kind: 'interview-mc', title: 'Multiple choice', task: 'Listen to an interview and choose the best answers.', minutes: 10, questions: 6, options: 4, clips: 1, clipOf: 'shared', clipWords: [480, 740], voices: 2, skill: 'Listening' },
      { kind: 'dual-matching', title: 'Multiple matching', task: 'Complete two matching tasks about five speakers.', minutes: 11, questions: 10, options: 8, distinct: 5, clips: 5, clipOf: 'cycle', clipWords: [70, 125], voices: 1, distinctSpeakers: true, skill: 'Listening' },
    ]),
    speaking: paper('speaking', 'Speaking', speakingCopy.short, speakingCopy.description, [
      { kind: 'interview', title: 'Interview', task: 'Answer questions about yourself.', minutes: 2, speaking: { prompts: 4, seconds: [30] }, topics: 4 },
      { kind: 'photo-choose', title: 'Long turn', task: 'Talk about two of three photos, then respond to your partner.', minutes: 4, speaking: { photos: 6, seconds: [60, 60, 30] }, topics: 2 },
      { kind: 'collaborative', title: 'Collaborative task', task: 'Discuss ideas with a partner and reach a decision.', minutes: 5, speaking: { ideas: 5, seconds: [15, 120, 60] } },
      { kind: 'discussion', title: 'Discussion', task: 'Develop and justify your views in a longer discussion.', minutes: 4, speaking: { prompts: 4, seconds: [60] } },
    ]),
  },
  skills: ['Reading', 'Use of English', 'Writing', 'Listening', 'Speaking'],
  skillMax: { Reading: 50, 'Use of English': 28, Writing: 40, Listening: 30, Speaking: 75 },
  // Practice estimates for the C1 Advanced scale. They are not an official conversion table.
  anchors: { Reading: [16, 23, 33, 43], 'Use of English': [7, 11, 17, 23], Writing: [10, 16, 24, 34], Listening: [8, 12, 18, 26], Speaking: [19, 30, 45, 66] },
  scalePoints: [142, 160, 180, 200], scaleTop: 210,
  grades: [[200, 'Grade A · C2'], [193, 'Grade B · C1'], [180, 'Grade C · C1'], [160, 'B2']], belowGrade: 'Below B2',
  writingWords: [220, 260], writingLabel: '220–260 words',
  speakingCriteria: ['Grammatical Resource', 'Lexical Resource', 'Discourse Management', 'Pronunciation', 'Interactive Communication', 'Global Achievement'],
  speakingWeights: { 'Grammatical Resource': 2, 'Lexical Resource': 2, 'Discourse Management': 2, Pronunciation: 2, 'Interactive Communication': 2, 'Global Achievement': 5 },
  speakingMax: 75, photoGrid: [3, 2],
  candidate: 'an advanced (CEFR C1) adult learner of English',
  speech: { pace: 1.06, gap: 0.16 },
}

export const LEVELS: Record<Level, LevelSpec> = { b1, b2, c1 }
export const levelOf = (level: Level = DEFAULT_LEVEL) => LEVELS[level] ?? LEVELS[DEFAULT_LEVEL]
export const partSpec = (level: Level, paper: Paper, part: number): PartSpec | undefined => levelOf(level).papers[paper].parts[part - 1]
export function requirePart(level: Level, paper: Paper, part: number) {
  const spec = partSpec(level, paper, part)
  if (!spec) throw new Error('Unknown part ' + paper + ' ' + part + ' for ' + level)
  return spec
}
export const partCount = (level: Level, paper: Paper) => levelOf(level).papers[paper].parts.length
export const maxParts = Math.max(...LEVEL_IDS.flatMap(level => Object.values(LEVELS[level].papers).map(item => item.parts.length)))
export const timingsFor = (level: Level, paper: Paper) => levelOf(level).papers[paper].parts.map(item => item.minutes)
export const countsFor = (level: Level, paper: Paper) => levelOf(level).papers[paper].parts.map(item => item.questions)

/** Parts of a paper whose marks add up to a skill. */
export function skillParts(level: Level, paper: Paper, skill: Skill) {
  return levelOf(level).papers[paper].parts.filter(item => item.skill === skill).map(item => item.part)
}
export function skillsOf(level: Level, paper: Paper) {
  return [...new Set(levelOf(level).papers[paper].parts.flatMap(item => item.skill ? [item.skill] : []))]
}

export function levelScale(level: Level, skill: Skill, raw: number): Score {
  const spec = levelOf(level)
  const marks = spec.anchors[skill]
  const max = spec.skillMax[skill]
  if (!marks || max === undefined) throw new Error(skill + ' is not assessed at ' + spec.code)
  const points = spec.scalePoints
  if (raw < marks[0]) return { skill, raw, max, scale: null, outside: true }
  if (raw >= marks[3]) {
    const scale = Math.round(points[3] + (spec.scaleTop - points[3]) * (Math.min(raw, max) - marks[3]) / (max - marks[3]))
    return { skill, raw, max, scale, outside: raw > marks[3] }
  }
  const next = marks.findIndex(mark => mark > raw)
  const ratio = (raw - marks[next - 1]) / (marks[next] - marks[next - 1])
  return { skill, raw, max, scale: Math.round(points[next - 1] + ratio * (points[next] - points[next - 1])), outside: false }
}

export function levelOverall(level: Level, scores: Score[]) {
  const spec = levelOf(level)
  const distinct = new Map(scores.map(score => [score.skill, score.scale]))
  if (spec.skills.some(skill => !distinct.has(skill)) || [...distinct.values()].some(value => value === null)) return { overall: null, grade: null }
  const overall = Math.round(spec.skills.reduce((sum, skill) => sum + (distinct.get(skill) ?? 0), 0) / spec.skills.length)
  const grade = spec.grades.find(([minimum]) => overall >= minimum)?.[1] ?? spec.belowGrade
  return { overall, grade }
}

/** Speaking total from 0–5 bands. Null when any criterion lacks evidence. */
export function speakingTotal(level: Level, criteria: { name: string; score: number | null }[]) {
  const spec = levelOf(level)
  if (criteria.some(item => item.score === null)) return null
  return criteria.reduce((sum, item) => sum + (item.score ?? 0) * (spec.speakingWeights[item.name] ?? 0), 0)
}

/** Clip used by the question at `index` within its part. */
export function clipIndex(spec: PartSpec, index: number) {
  switch (spec.clipOf) {
    case 'each': return index
    case 'pair': return Math.floor(index / 2)
    case 'cycle': return index % (spec.clips ?? 1)
    default: return 0
  }
}

/** Kinds that place numbered gaps in the passage, and those answered by typing in the gap. */
export const inlineKinds: readonly PartKind[] = ['mc-cloze', 'open-cloze', 'word-formation', 'gapped-text']
export const typedGapKinds: readonly PartKind[] = ['open-cloze', 'word-formation']
export const workedExampleKinds: readonly PartKind[] = ['mc-cloze', 'open-cloze', 'word-formation', 'transformation']

export const strategyTips: Record<ObjectiveKind, string> = {
  'short-texts': 'Work out who wrote the message and why. Then choose the option that says the same thing in different words.',
  'people-matching': 'Underline what each person needs. Check that the text matches every requirement, not only one of them.',
  'mc-cloze': 'Read both sides of the gap. Which option makes a natural phrase?',
  'open-cloze': 'Check the role of the missing word. It might be an auxiliary verb, a pronoun or a linking word.',
  'word-formation': 'Identify the part of speech, then check the meaning and whether you need a plural or a negative.',
  'transformation': 'Keep the meaning and tense of the first sentence. Use the key word unchanged.',
  'mc-text': 'Find the relevant idea. Check whose view it is and how it differs from the alternatives.',
  'gapped-text': 'Look on both sides of the gap for clues in pronouns, verb tenses and the direction of the argument.',
  'cross-text': 'Summarise each writer’s view on the issue in a few words before you compare them.',
  'multi-matching': 'Paraphrase the statement first. Several sections may cover the same topic from different angles.',
  'short-extracts': 'Read the options first. Listen for contrasts, paraphrases and the final decision.',
  'short-dialogues': 'Decide what the question asks about, such as a feeling or a plan. The first idea you hear is often changed later.',
  'paired-extracts': 'Each conversation has two questions. Listen for attitude and agreement as well as facts.',
  'gap-fill': 'Predict the type of word for each gap. Write the exact words you hear and check the spelling.',
  'interview-mc': 'Read the questions first. The answer is usually expressed in different words from the options.',
  'five-speakers': 'Listen for each speaker’s main point. Details from other options are often mentioned to distract you.',
  'dual-matching': 'Do both tasks as you listen. Keep each speaker’s two answers separate in your notes.',
}

/** Bundled demo media: one folder per level under public/demo. */
export function demoMediaPath(level: Level, name: string) { return '/demo/' + level + '/' + name }
export function introPath(level: Level, part: number) { return '/demo/' + level + '/intro-' + part + '.wav' }

/**
 * B2 demo files used to sit directly in /demo and /intro-n.wav. Exams saved by
 * earlier versions keep those URLs inside their stored units and exports, so
 * next.config.ts serves the same files under the old paths.
 */
export const legacyB2Names = [
  'extract-1', 'extract-2', 'extract-3', 'extract-4', 'extract-5', 'extract-6', 'extract-7', 'extract-8',
  'library', 'market', 'walking-1', 'walking-2', 'walking-3', 'walking-4', 'walking-5',
  'partner-2-1-0', 'partner-3-1-0', 'partner-3-1-1', 'partner-3-1-2', 'partner-3-1-3', 'partner-3-2-0', 'partner-3-2-1',
  'partner-4-0-0', 'partner-4-0-1', 'partner-4-1-0', 'partner-4-1-1', 'partner-4-2-0', 'partner-4-2-1', 'partner-4-3-0', 'partner-4-3-1',
  'speaking-1-0', 'speaking-1-1', 'speaking-1-2', 'speaking-1-3', 'speaking-2-0', 'speaking-2-1', 'speaking-2-2',
  'speaking-3-0', 'speaking-3-1', 'speaking-4-0', 'speaking-4-1', 'speaking-4-2', 'speaking-4-3',
] as const

/** Maps a stored demo URL to the file that now holds it. Paths that already name a level are unchanged. */
export function currentDemoPath(url: string) {
  const intro = /^\/intro-(\d)\.wav$/.exec(url)
  if (intro) return introPath('b2', Number(intro[1]))
  const flat = /^\/demo\/([a-z0-9-]+\.(?:wav|webp))$/.exec(url)
  return flat ? demoMediaPath('b2', flat[1]) : url
}
