import type { PublicUnit, SpeakingPrompt } from './exam'
import { requirePart, type Level } from './levels'

export type LevelPhase = {
  id: string; part: number; kind: 'answer' | 'partner' | 'prepare' | 'dialogue'; label: string; seconds: number
  prompt: string; index: number
  /** First photograph shown in this phase and how many to show. */
  photoFrom?: number; photoCount?: number
}

// Phases follow the task type, so the B1 single-photo turn and the C1
// three-photo turn reuse the same recording and partner flow as B2.
export function phasesFor(level: Level, units: Pick<PublicUnit, 'part' | 'speaking'>[]): LevelPhase[] {
  return units.flatMap(({ part, speaking }) => {
    if (!speaking) return []
    const spec = requirePart(level, 'speaking', part)
    const seconds = spec.speaking?.seconds ?? []
    const make = (kind: LevelPhase['kind'], label: string, time: number, prompt: string, index: number, photoFrom?: number, photoCount?: number): LevelPhase =>
      ({ id: part + '-' + index, kind, label, seconds: time, prompt, index, part, ...(photoFrom === undefined ? {} : { photoFrom, photoCount }) })
    switch (spec.kind) {
      case 'interview':
        return [speaking.question, ...speaking.questions].slice(0, 4).map((prompt, index) => make('answer', 'Interview', seconds[0], prompt, index))
      case 'photo-describe':
        return [
          make('answer', 'Describe your photo', seconds[0], speaking.question, 0, 0, 1),
          make('partner', 'Listen to your partner', seconds[1], speaking.decision, 1, 1, 1),
        ]
      case 'photo-compare':
        return [
          make('answer', 'Compare your photos', seconds[0], speaking.question, 0, 0, 2),
          make('partner', 'Listen to your partner', seconds[1], speaking.decision, 1, 2, 2),
          make('answer', 'Comment on their photos', seconds[2], speaking.followUp, 2, 2, 2),
        ]
      case 'photo-choose':
        return [
          make('answer', 'Talk about two photos', seconds[0], speaking.question, 0, 0, 3),
          make('partner', 'Listen to your partner', seconds[1], speaking.decision, 1, 3, 3),
          make('answer', 'Comment on their photos', seconds[2], speaking.followUp, 2, 3, 3),
        ]
      case 'collaborative':
        return [
          make('prepare', 'Read the ideas', seconds[0], speaking.question, 0),
          make('dialogue', 'Discuss the ideas', seconds[1], speaking.question, 1),
          make('dialogue', 'Reach a decision', seconds[2], speaking.decision, 2),
        ]
      case 'discussion':
        return [speaking.question, ...speaking.questions].slice(0, 4).map((prompt, index) => make('dialogue', 'Final discussion', seconds[0], prompt, index))
      default:
        return []
    }
  })
}

/** Index of an examiner prompt in its bundled demo recordings. */
export function promptMediaIndex(task: SpeakingPrompt, phase: Pick<LevelPhase, 'prompt'>) {
  return [task.question, task.followUp, task.decision, ...task.questions].filter(Boolean).indexOf(phase.prompt)
}

/** Header shown above the photographs and the collaborative diagram. */
export function phaseCaption(level: Level, phase: LevelPhase) {
  const kind = requirePart(level, 'speaking', phase.part).kind
  if (kind === 'collaborative') return 'PART ' + phase.part + ' · COLLABORATIVE TASK'
  if (phase.photoCount) return phase.photoCount === 1 ? 'PHOTOGRAPH · ' + (phase.photoFrom === 0 ? 'YOURS' : 'YOUR PARTNER’S')
    : 'PHOTOGRAPHS · SET ' + (phase.photoFrom === 0 ? 1 : 2)
  return 'EXAMINER QUESTION'
}
export function photoInstruction(level: Level, phase: LevelPhase) {
  if (phase.index !== 0 || !phase.photoCount) return ''
  const kind = requirePart(level, 'speaking', phase.part).kind
  if (kind === 'photo-describe') return 'Describe what you can see in your photograph. You have one minute.'
  if (kind === 'photo-choose') return 'Choose two of the three photographs and answer the questions. You have one minute.'
  return 'Compare the two photographs and answer the question. You have one minute.'
}
