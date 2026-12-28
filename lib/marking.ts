import type { Feedback, Outcome, PublicUnit, Question, Score, Unit } from './exam'
import { taskKey } from './exam'
import { DEFAULT_LEVEL, levelScale, partCount, partSpec, skillParts, skillsOf } from './levels'
import type { CueMedia } from './listening'

const cleaned = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
  .replace(/[.,!?;:]+$/g, '').trim()
const comparable = (value: string) => cleaned(value).replace(/\bcan't\b/g, 'cannot')
  .replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not').replace(/'ve\b/g, ' have')
  .replace(/'re\b/g, ' are').replace(/'ll\b/g, ' will').replace(/'m\b/g, ' am')
  .replace(/'d\b/g, ' had').replace(/[.,!?;:]+$/g, '')
const wordsOf = (value: string): string[] => value.match(/[a-z0-9]+(?:['-][a-z0-9]+)*/g) ?? []
const rawWords = (value: string) => wordsOf(value).length

export function redact(unit: Unit): PublicUnit {
  return { ...unit, questions: unit.questions.map(({ key: _key, ...visible }) => visible),
    clips: unit.clips.map(({ id, media }) => ({ id, media })) }
}

// Marks per question, the key-word rule and "use each option once" all come from
// the level's format. A unit without a level is B2, as before.
const specOf = (unit: Unit) => partSpec(unit.level ?? DEFAULT_LEVEL, unit.paper, unit.part)
export function maximum(unit: Unit) { return specOf(unit)?.marks ?? 1 }

export function mark(unit: Unit, item: Question, answer: string) {
  if (!answer.trim()) return 0
  const spec = specOf(unit)
  const transform = spec?.kind === 'transformation'
  const convert = transform ? comparable : cleaned
  const received = convert(answer)
  const [least, most] = spec?.answerWords ?? [2, 5]
  if (transform && (rawWords(received) < least || rawWords(received) > most)) return 0
  const choices = item.key.answers.map(convert)
  if (choices.includes(received)) return maximum(unit)
  if (!transform) return 0
  // The key word must appear unchanged; a segment alone is not enough.
  const keyWords = item.stem ? wordsOf(convert(item.stem)) : []
  const receivedWords = wordsOf(received)
  if (keyWords.length && !keyWords.every(word => receivedWords.includes(word))) return 0
  const partial = item.key.partial.map(convert).filter(Boolean)
  const oneSegment = partial.some(segment => received === segment || received.startsWith(segment + ' ') || received.endsWith(' ' + segment))
  return oneSegment ? 1 : 0
}

export function gradeObjective(unit: Unit, answers: Record<string, string>): Feedback {
  const outcomes = unit.questions.map((item): Outcome => {
    const answer = answers[taskKey(unit.paper, unit.part, item.id)] ?? ''
    // Cambridge marks each item against its own key, so a repeated letter in another item does not affect this one.
    const earned = mark(unit, item, answer)
    const display = (choice: string) => {
      const option = item.options.find(option => option.id === choice)
      return option ? option.id + ' · ' + option.text : choice
    }
    const clip = unit.clips.find(clip => clip.id === item.clip)
    const cue = item.key.cue?.split(/\.{3}|…/)[0].trim() ?? ''
    const index = clip?.lines.findIndex(line => cue && cleaned(line.text).includes(cleaned(cue))) ?? -1
    const media = clip?.media as CueMedia | undefined
    const segment = media && index >= 0 ? media.segments?.[index] : undefined
    return {
      id: item.id, number: item.number, answer: display(answer), correct: item.key.answers.map(display),
      earned, max: maximum(unit), evidence: item.key.evidence,
      explanation: item.key.explanation,
      distractors: item.key.distractors, skill: item.key.skill, drill: item.key.drill,
      clip: media && { ...media, url: media.url + (segment !== undefined ? '#t=' + segment : '') }, cue: item.key.cue,
    }
  })
  const max = outcomes.reduce((sum, item) => sum + item.max, 0)
  const points = outcomes.reduce((sum, item) => sum + item.earned, 0)
  const weak = outcomes.filter(item => item.earned < item.max)
  const good = outcomes.filter(item => item.earned === item.max)
  const priority = [...new Set(weak.map(item => item.skill))].sort((a, b) => weak.filter(item => item.skill === b).length - weak.filter(item => item.skill === a).length)[0]
  const target = weak.find(item => item.skill === priority) ?? outcomes[0]
  return {
    part: unit.part, title: unit.title, points, max, outcomes,
    transcript: unit.paper === 'listening' ? unit.clips : undefined,
    summary: points === max ? 'You earned full marks for this part.' : 'You scored ' + points + ' of ' + max + ' marks in this part.',
    strengths: [...new Set(good.map(item => item.skill))].slice(0, 3).map(skill => 'You showed skill in ' + skill.toLowerCase() + '.'),
    priority: priority ? 'Practise ' + priority.toLowerCase() + '. Start by reviewing question ' + target.number + '.' : 'Explain the evidence before checking the options to reinforce your strategy.',
    exercise: target?.drill ?? 'Try a similar task and explain which clue supports your answer.',
  }
}

export function scoresFor(units: Unit[], parts: Feedback[]): Score[] {
  const paper = units[0]?.paper
  if (!paper) return []
  const level = units[0].level ?? DEFAULT_LEVEL
  const matched = (numbers: number[]) => numbers.every(part => parts.some(feedback => feedback.part === part && feedback.points !== null && !feedback.sample))
  const total = (numbers: number[]) => parts.filter(item => numbers.includes(item.part)).reduce((sum, item) => sum + (item.points ?? 0), 0)
  if (paper === 'speaking') {
    const global = parts.find(item => item.part === 0)
    return units.length === partCount(level, 'speaking') && global && global.points !== null && !global.sample
      ? [levelScale(level, 'Speaking', global.points)] : []
  }
  // Each skill adds up the parts the level assigns to it. A skill is reported
  // only when all of its parts have been marked.
  return skillsOf(level, paper).flatMap(skill => {
    const numbers = skillParts(level, paper, skill)
    return matched(numbers) ? [levelScale(level, skill, total(numbers))] : []
  })
}
