import { DEFAULT_LEVEL, levelOf, type Level } from './levels'

export const PAPERS = {
  reading: { label: 'Reading & Use of English', short: 'Reading', minutes: 75, description: 'Reading, grammar and vocabulary', parts: ['Multiple-choice cloze', 'Open cloze', 'Word formation', 'Key word transformations', 'Multiple choice', 'Gapped text', 'Multiple matching'] },
  writing: { label: 'Writing', short: 'Writing', minutes: 80, description: 'Structure and style', parts: ['Essay', 'Choice of task'] },
  listening: { label: 'Listening', short: 'Listening', minutes: 40, description: 'Listening comprehension', parts: ['Short extracts', 'Sentence completion', 'Multiple matching', 'Interview'] },
  speaking: { label: 'Speaking', short: 'Speaking', minutes: 14, description: 'Conversation and pronunciation', parts: ['Interview', 'Comparing photographs', 'Collaborative task', 'Discussion'] },
} as const

export type Paper = keyof typeof PAPERS
export const PAPER_IDS = Object.keys(PAPERS) as Paper[]
export type Mode = 'exam' | 'paper' | 'exercise' | 'review'
export type Source = 'demo' | 'ai'
export type Scope = { mode: Mode; paper?: Paper; part?: number; focus?: string }
export type Option = { id: string; text: string }
export type Passage = { label: string; text: string }
export type Media = { url: string; duration: number; quadrant?: number }
export type Clip = { id: string; lines: { voice: number; text: string; media?: Media }[]; media?: Media }
export type ObjectiveNotes = { explanation: string; distractors: string; skill: string; drill: string }
export type SpanishFeedback = { summary: string; strengths: string[]; priority: string; exercise: string; criteria?: { evidence: string; advice: string }[] }
export type Question = {
  id: string; number: number; prompt: string; options: Option[]; stem?: string; clip?: string;
  key: ObjectiveNotes & { answers: string[]; partial: string[]; evidence: string; cue?: string; spanish?: ObjectiveNotes };
}
export type WritingTask = { id: string; genre: string; title: string; prompt: string; points: string[] }
export type SpeakingPrompt = { question: string; followUp: string; photos: string[]; visuals: Media[]; ideas: string[]; questions: string[]; decision: string }
// `level` is absent on units saved before B1 and C1 existed, which are all B2.
export type Unit = { level?: 'b1' | 'b2' | 'c1'; paper: Paper; part: number; title: string; instructions: string; passages: Passage[]; questions: Question[]; clips: Clip[]; writing: WritingTask[]; speaking?: SpeakingPrompt }
export type PublicUnit = Omit<Unit, 'questions' | 'clips'> & { questions: Omit<Question, 'key'>[]; clips: { id: string; media?: Media }[] }
export type Outcome = ObjectiveNotes & { id: string; number: number; answer: string; correct: string[]; earned: number; max: number; evidence: string; clip?: Media; cue?: string; spanish?: ObjectiveNotes }
export type Criterion = { name: string; score: number | null; evidence: string; advice: string }
export type Turn = { id: string; part: number; role: 'examiner' | 'partner' | 'candidate'; at: number; text: string; media?: Media }
export type Feedback = { part: number; title: string; points: number | null; max: number; summary: string; strengths: string[]; priority: string; exercise: string; outcomes?: Outcome[]; criteria?: Criterion[]; transcript?: Clip[]; revision?: string; sample?: boolean; taskId?: string; spanish?: SpanishFeedback }
export type Report = { parts: Feedback[]; skills: Score[]; overall: number | null; grade: string | null; attemptedAt: string; turns?: Turn[]; sample?: boolean; reviewer?: string }
export type Score = { skill: Skill; raw: number; max: number; scale: number | null; outside: boolean }
export type Skill = 'Reading' | 'Use of English' | 'Writing' | 'Listening' | 'Speaking'
export type UnitStatus = { paper: Paper; part: number; state: 'queued' | 'generating' | 'ready' | 'error'; error?: string }
export type Run = { id: string; materialId: string; materialNumber: number; level: Level; scope: Scope; source: Source; createdAt: string; units: UnitStatus[]; attempts: { id: string; paper: Paper; state: string; elapsed: number; restartPart?: number; previousId?: string }[]; sent?: SentInfo }
export type Attempt = { serverNow?: number; examReference: string; restartPart?: number; previousId?: string; id: string; runId: string; level: Level; source: Source; mode: Mode; paper: Paper; state: 'active' | 'submitted' | 'grading' | 'graded'; startedAt: number; endsAt: number | null; answers: Record<string, string>; marked: string[]; plays: Record<string, number>; units: PublicUnit[]; turns: Turn[]; report?: Report; previousReport?: Report; error?: string; review?: ReviewInfo; sendsToTeacher?: boolean }
export type SentInfo = { teacher: string; title: string; dueAt: string | null; marking: 'auto' | 'teacher' }
export type ReviewInfo = { state: 'pending' | 'reviewed'; sentAt: string; reviewer?: string }
export type Usage = { month: string; used: number; reserved: number; budget: number; events: { kind: string; amount: number; state: string; at: string }[] }

export const timings: Record<Paper, number[]> = { reading: [8, 8, 8, 10, 13, 13, 15], writing: [40, 40], listening: [10, 10, 9, 11], speaking: [2, 4, 4, 4] }
export const COUNTS: Partial<Record<Paper, number[]>> = { reading: [8, 8, 8, 6, 6, 6, 10], listening: [8, 10, 5, 7] }
export const WRITING_CRITERIA = ['Content', 'Communicative Achievement', 'Organisation', 'Language']
export const SPEAKING_CRITERIA = ['Grammar and Vocabulary', 'Discourse Management', 'Pronunciation', 'Interactive Communication', 'Global Achievement']
export const SKILL_MAX: Record<Skill, number> = { Reading: 42, 'Use of English': 28, Writing: 40, Listening: 30, Speaking: 60 }

// Published B2 First practice-test anchors, ordered by practice marks.
const anchors: Record<Skill, number[]> = { Reading: [10, 16, 24, 37], 'Use of English': [7, 11, 18, 24], Writing: [10, 16, 24, 34], Listening: [8, 12, 18, 27], Speaking: [14, 24, 36, 54] }
const scalePoints = [122, 140, 160, 180]

export function scoreScale(skill: Skill, raw: number): Score {
  const marks = anchors[skill]
  const max = SKILL_MAX[skill]
  if (raw < marks[0]) return { skill, raw, max, scale: null, outside: true }
  if (raw >= marks[3]) {
    const scale = Math.round(180 + 10 * (Math.min(raw, max) - marks[3]) / (max - marks[3]))
    return { skill, raw, max, scale, outside: raw > marks[3] }
  }
  const next = marks.findIndex(mark => mark > raw)
  const ratio = (raw - marks[next - 1]) / (marks[next] - marks[next - 1])
  return { skill, raw, max, scale: Math.round(scalePoints[next - 1] + ratio * (scalePoints[next] - scalePoints[next - 1])), outside: false }
}

export function overallScore(scores: Score[]) {
  const distinct = new Map(scores.map(score => [score.skill, score.scale]))
  if (distinct.size !== 5 || [...distinct.values()].some(value => value === null)) return { overall: null, grade: null }
  const overall = Math.round([...distinct.values()].reduce<number>((sum, value) => sum + (value ?? 0), 0) / 5)
  const grade = overall >= 180 ? 'Grade A · C1' : overall >= 173 ? 'Grade B · B2' : overall >= 160 ? 'Grade C · B2' : overall >= 140 ? 'B1' : 'Below B1'
  return { overall, grade }
}

export function unitsFor(scope: Scope, level: Level = DEFAULT_LEVEL) {
  return (scope.paper ? [scope.paper] : PAPER_IDS).flatMap(paper =>
    levelOf(level).papers[paper].parts.filter(item => !scope.part || item.part === scope.part).map(({ part }) => ({ paper, part })))
}

export function hasSolutions(units: Pick<UnitStatus, 'paper' | 'state'>[]) {
  return units.some(unit => unit.state === 'ready' && (unit.paper === 'reading' || unit.paper === 'listening'))
}

export function answerText(question: Pick<Question, 'options'>, value: string) {
  return question.options.find(option => option.id === value)?.text ?? value
}

export function taskKey(paper: Paper, part: number, id: string) { return `${paper}-${part}-${id}` }

export function formatTime(seconds: number) {
  const bounded = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(bounded / 60).toString().padStart(2, '0')}:${(bounded % 60).toString().padStart(2, '0')}`
}

// The countdown is advisory. Only a manual submission stops elapsed time.
export function elapsedSeconds(started: number, submitted?: string | null, now = Date.now()) {
  const stop = submitted ? Date.parse(submitted) : now
  return Math.max(0, Math.floor((stop - started) / 1000))
}

export function eur(value: number) { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(value) }
export function wordCount(value: string) { return value.trim().match(/\p{L}+(?:[’'\-]\p{L}+)*|\p{N}+/gu)?.length ?? 0 }
