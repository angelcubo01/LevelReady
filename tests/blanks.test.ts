import { test } from 'node:test'
import assert from 'node:assert/strict'
import { singleBlank, tidyVoices } from '../lib/ai-level'

test('singleBlank unifies every way a model writes the gap', () => {
  const cases: [string, string[], string][] = [
    ['The club was founded in {{9}}.', ['1998'], 'The club was founded in ______.'],
    ['The club was founded in [ ].', ['1998'], 'The club was founded in ______.'],
    ['The club was founded in ____.', ['1998'], 'The club was founded in ______.'],
    ['The club was founded in ........', ['1998'], 'The club was founded in ______'],
    ['The club was founded in …', ['1998'], 'The club was founded in ______'],
    ['The club was founded in ______ ______.', ['1998'], 'The club was founded in ______.'],
    ['The club was founded in 1998.', ['1998'], 'The club was founded in ______.'],
    ['Members bring a waterproof jacket.', ['jacket', 'waterproof jacket'], 'Members bring a ______.'],
  ]
  for (const [prompt, answers, expected] of cases) assert.equal(singleBlank(prompt, answers), expected)
})

test('tidyVoices keeps a monologue to one voice and clamps indexes', () => {
  const clips = [{ lines: [{ voice: 2, text: 'a' }, { voice: 0, text: 'b' }] }]
  tidyVoices(clips, true)
  assert.deepEqual(clips[0].lines.map(line => line.voice), [2, 2])
  const two = [{ lines: [{ voice: 7, text: 'a' }, { voice: 1.2, text: 'b' }] }]
  tidyVoices(two, false)
  assert.deepEqual(two[0].lines.map(line => line.voice), [2, 1])
})

import { shuffleOptionOrder, relabelNote } from '../lib/ai-level'

const base = { explanation: '', distractors: '', drill: '' }
const options = (...texts: string[]) => texts.map((text, index) => ({ id: String.fromCharCode(65 + index), text }))

test('shuffling moves the key and the letters quoted in the notes together', () => {
  for (let run = 0; run < 200; run++) {
    const item = { ...base, options: options('stick to', 'hold on', 'hang about', 'stand by'), answers: ['A'],
      distractors: 'B overstates it. C is not mentioned. D is unrelated.', spanish: { ...base, distractors: 'B exagera. C no se menciona. D no tiene relación.' } }
    shuffleOptionOrder({ questions: [item] })
    const correct = item.options.find(option => option.id === item.answers[0])!
    assert.equal(correct.text, 'stick to')
    assert.deepEqual(item.options.map(option => option.id), ['A', 'B', 'C', 'D'])
    const named = (note: string) => [...note.matchAll(/\b([A-D])\b/g)].map(match => match[1])
    const wrongLetters = item.options.filter(option => option.text !== 'stick to').map(option => option.id).sort()
    assert.deepEqual(named(item.distractors).sort(), wrongLetters)
    assert.deepEqual(named(item.spanish.distractors).sort(), wrongLetters)
    // Each remark still sits on the same option text.
    const textOf = (letter: string) => item.options.find(option => option.id === letter)!.text
    assert.equal(textOf(item.distractors.match(/(\w) overstates/)![1]), 'hold on')
  }
})

test('the answer is spread over every position, not always A', () => {
  const seen = new Set<string>()
  for (let run = 0; run < 100; run++) {
    const item = { ...base, options: options('a1', 'b1', 'c1'), answers: ['A'] }
    shuffleOptionOrder({ questions: [item] })
    seen.add(item.answers[0])
  }
  assert.deepEqual([...seen].sort(), ['A', 'B', 'C'])
})

test('an article "A" in a note is never mistaken for option A, and an unclear note blocks the shuffle', () => {
  const map = new Map([['A', 'C'], ['B', 'A'], ['C', 'B']])
  assert.equal(relabelNote('A wrongly suggests it. B is odd.', map, false), 'C wrongly suggests it. A is odd.')
  assert.equal(relabelNote('A full colour plan made it easier. B is odd.', map, false), null)
  assert.equal(relabelNote('Option A and B are close.', map, false), 'Option C and A are close.')
  assert.equal(relabelNote('A diferencia de B, C es correcta.', map, true), 'A diferencia de A, B es correcta.')
  const item = { ...base, options: options('x', 'y', 'z'), answers: ['A'], explanation: 'A full colour plan made it easier.' }
  const before = JSON.stringify(item)
  shuffleOptionOrder({ questions: [item] })
  assert.equal(JSON.stringify(item), before)
})

import { isRangeHeading } from '../lib/ai-level'

test('a bare question range is a heading, a real statement is not', () => {
  for (const heading of ['Questions 43–52', 'Questions 43-52', 'question 9', 'Questions 43–52.']) assert.equal(isRangeHeading(heading), true, heading)
  for (const statement of ['Which account says the writer delayed complaining?', 'Questions 43–52 are about flats', '']) assert.equal(isRangeHeading(statement), false, statement)
})
