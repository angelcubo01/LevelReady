import type { Feedback, Outcome, Report } from './exam'
import type { StudentLocale } from './student-locale'
import { hasSpanish, studentText } from './student-text'

export function objectiveCoaching(outcomes: Outcome[], points: number, max: number, locale: StudentLocale = 'en') {
  const weak = outcomes.filter(item => item.earned < item.max)
  const good = outcomes.filter(item => item.earned === item.max)
  const priority = [...new Set(weak.map(item => item.skill))].sort((a, b) => weak.filter(item => item.skill === b).length - weak.filter(item => item.skill === a).length)[0]
  const target = weak.find(item => item.skill === priority) ?? outcomes[0]
  return {
    summary: points === max ? studentText(locale, 'You earned full marks for this part.') : studentText(locale, 'You scored {points} of {max} marks in this part.', { points, max }),
    strengths: [...new Set(good.map(item => item.skill))].slice(0, 3).map(skill => studentText(locale, 'You showed skill in {skill}.', { skill: skill.toLowerCase() })),
    priority: priority ? studentText(locale, 'Practise {skill}. Start by reviewing question {n}.', { skill: priority.toLowerCase(), n: target.number })
      : studentText(locale, 'Explain the evidence before checking the options to reinforce your strategy.'),
    exercise: target?.drill ?? studentText(locale, 'Try a similar task and explain which clue supports your answer.'),
  }
}

const staticText = (value: string) => studentText('es', value)

export function feedbackInLanguage(part: Feedback, locale: StudentLocale): Feedback {
  if (locale === 'en') return part
  if (part.outcomes) {
    const outcomes = part.outcomes.map(item => ({ ...item, ...item.spanish }))
    const coaching = outcomes.every(item => item.spanish)
      ? objectiveCoaching(outcomes, part.points ?? 0, part.max, 'es')
      : {
        summary: part.points === part.max ? staticText('You earned full marks for this part.') : studentText('es', 'You scored {points} of {max} marks in this part.', { points: part.points ?? 0, max: part.max }),
        strengths: [], priority: staticText('Review the questions where you lost marks.'),
        exercise: staticText('Try a similar task and explain which clue supports your answer.'),
      }
    return { ...part, ...coaching, outcomes }
  }
  return {
    ...part,
    summary: part.spanish?.summary ?? staticText(part.summary),
    strengths: part.spanish?.strengths ?? part.strengths.map(staticText),
    priority: part.spanish?.priority ?? staticText(part.priority),
    exercise: part.spanish?.exercise ?? staticText(part.exercise),
    criteria: part.criteria?.map((row, index) => ({
      ...row, evidence: part.spanish?.criteria?.[index]?.evidence ?? staticText(row.evidence),
      advice: part.spanish?.criteria?.[index]?.advice ?? staticText(row.advice),
    })),
  }
}

export function needsSpanishFeedback(part: Feedback) {
  if (part.outcomes) return part.outcomes.some(item => !item.spanish)
  if (part.spanish) return false
  const phrases = [part.summary, ...part.strengths, part.priority, part.exercise,
    ...(part.criteria ?? []).flatMap(row => [row.evidence, row.advice])]
  return phrases.some(phrase => phrase && !hasSpanish(phrase))
}

export function reportNeedsSpanish(report: Report) {
  return report.parts.some(needsSpanishFeedback)
}
