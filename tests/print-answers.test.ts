import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readable } from '../lib/print'

// Answer keys are stored lower-case for comparison; the printed key must read like normal English.
test('printed answers get their capitals back', () => {
  const cases: [string, string, string][] = [
    ['have not seen sam since', 'I last saw Sam in March. I {{25}} March.', 'Have not seen Sam since'],
    ['whether i had checked', '“Have you checked the lock?” Leo asked me.', 'Whether I had checked'],
    ['wish i hadn’t told', 'I regret telling Sam about the plan.', 'Wish I hadn’t told'],
    ['was not warm enough', 'The room was too cold for anyone to work in.', 'Was not warm enough'],
    ['don’t have to book', 'You do not need to book.', 'Don’t have to book'],
    ['i’d', '', 'I’d'],
    ['tuesday', 'Small repairs are usually done on ______ mornings.', 'Tuesday'],
    ['saturday morning', '', 'Saturday morning'],
    ['ladder', 'The service began after the manager needed a', 'ladder'],
    ['than', 'Mara suggested fixing the lamp rather ____ buying one.', 'than'],
  ]
  for (const [input, context, expected] of cases) assert.equal(readable(input, context), expected, input)
})
