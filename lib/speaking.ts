import type { PublicUnit, SpeakingPrompt } from './exam'

export type Phase = { id: string; part: number; kind: 'answer' | 'partner' | 'prepare' | 'dialogue'; label: string; seconds: number; prompt: string; photoFrom?: number; index: number }

export function speakingPhases(units: Pick<PublicUnit, 'part' | 'speaking'>[]): Phase[] {
  return units.flatMap(({ part, speaking }) => {
    if (!speaking) return []
    const make = (kind: Phase['kind'], label: string, seconds: number, prompt: string, index: number, photoFrom?: number): Phase =>
      ({ id: part + '-' + index, kind, label, seconds, prompt, photoFrom, index, part })
    if (part === 1) return [speaking.question, ...speaking.questions].slice(0, 4)
      .map((prompt, index) => make('answer', 'Interview', 27, prompt, index))
    if (part === 2) return [
      make('answer', 'Compare your photos', 60, speaking.question, 0, 0),
      make('partner', 'Listen to your partner', 60, speaking.decision, 1, 2),
      make('answer', 'Comment on their photos', 30, speaking.followUp, 2, 2),
    ]
    if (part === 3) return [
      make('prepare', 'Read the ideas', 15, speaking.question, 0),
      make('dialogue', 'Discuss the ideas', 120, speaking.question, 1),
      make('dialogue', 'Reach a decision', 60, speaking.decision, 2),
    ]
    return [speaking.question, ...speaking.questions].slice(0, 4)
      .map((prompt, index) => make('dialogue', 'Final discussion', 53, prompt, index))
  })
}
const demoPartnerText = "Well, both pictures show people trying to learn something, but I think they need quite different conditions to concentrate. In the library, for instance, everyone seems to have their own space. I'd find that useful if I had to read something complicated. Mind you, when a room is that quiet, even a tiny noise can be distracting. In the other picture they're drawing outside, and I suppose people could walk past and interrupt them. On the other hand, they've got something real to look at. If I were trying to draw a tree, I'd much rather sit under it than look at a photo of it in a book. So I think it really depends on the activity."
// Scripted alternatives keep the free demo independent of speech recognition.
export const demoExchanges: Record<string, string[]> = {
  '2-1': [demoPartnerText],
  '3-1': [
    "I'd probably try a free session first. If I didn't enjoy it, I wouldn't have lost any money. How about you?",
    "What about having a mentor? I find it much easier to keep going when someone's expecting me to turn up.",
    "There's also the online group. You can join from home, but would you get enough practice that way?",
    "I quite like the idea of an outdoor workshop. It might attract people who hated sitting in a classroom at school.",
  ],
  '3-2': [
    "I'm leaning towards the online groups. You'd save the journey there and back. Shall we go with that, or do you prefer another option?",
    "I suppose the key is being able to fit it round work. Which one shall we settle on?",
  ],
  '4-0': [
    "My last boss gave us Friday afternoons to study. It worked well, though it was a small team. Could a busy shop do that?",
    "I think even an hour a week would help. The hard part would be deciding who covers your shift.",
  ],
  '4-1': [
    "For me, it's the fear of being a beginner again. Do you think adults worry more about making mistakes?",
    "Finding the time is tricky too. By the time I get home, I'm usually too tired to study.",
  ],
  '4-2': [
    "My grandad taught me to cook, and I showed him how to edit videos. Have you ever swapped skills like that?",
    "I like the different perspectives. Someone younger might question a method we've used for years.",
  ],
  '4-3': [
    "I quite like working alone at first. Once I know the basics, a group helps me spot mistakes. How about you?",
    "I suppose it depends on the subject too. It's hard to practise a conversation on your own, isn't it?",
  ],
}

export function demoReply(phase: Phase, previous: string[], exchanges = demoExchanges) {
  const options = exchanges[phase.id]
  if (!options) throw new Error('No demo partner for this turn.')
  const index = previous.filter(text => options.includes(text)).length % options.length
  return { text: options[index], key: 'partner-' + phase.id + '-' + index }
}
export function phaseMediaIndex(task: SpeakingPrompt, phase: Phase) {
  return [task.question, task.followUp, task.decision, ...task.questions].filter(Boolean).indexOf(phase.prompt)
}
