import assert from 'node:assert/strict'
import { test } from 'node:test'
import { taskKey, wordCount, type Skill, type Unit } from '../lib/exam'
import { LEVELS, clipIndex, countsFor, partSpec } from '../lib/levels'
import { gradeObjective } from '../lib/marking'
import { phasesFor } from '../lib/speaking-levels'
import { demoExchanges, demoUnits } from '../lib/demo/c1'

const spec = LEVELS.c1
const normal = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
const unitsOf = (paper: Unit['paper']) => demoUnits.filter(unit => unit.paper === paper)
const words = (value: string) => wordCount(value.replace(/\{\{\d+\}\}/g, ' '))
const inside = (value: number, [low, high]: readonly [number, number]) => value >= low && value <= high

test('C1 demo has the right number of parts and questions', () => {
  assert.deepEqual(['reading', 'writing', 'listening', 'speaking'].map(paper => unitsOf(paper as Unit['paper']).length), [8, 2, 4, 4])
  for (const paper of ['reading', 'listening'] as const) {
    assert.deepEqual(unitsOf(paper).map(unit => unit.questions.length), countsFor('c1', paper))
    unitsOf(paper).forEach((unit, index) => assert.equal(unit.part, index + 1))
  }
  for (const unit of demoUnits) {
    const part = partSpec('c1', unit.paper, unit.part)!
    assert.equal(unit.title, part.title)
    unit.questions.forEach((question, index) => {
      assert.equal(question.number, part.first + index)
      if (part.options) assert.equal(question.options.length, part.options, 'options in ' + question.id)
      else if (!part.shared) assert.equal(question.options.length, 0)
    })
  }
})

test('C1 ids are unique and answers exist among the options', () => {
  for (const unit of demoUnits) {
    assert.equal(new Set(unit.questions.map(item => item.id)).size, unit.questions.length)
    for (const item of unit.questions) {
      assert.ok(item.key.answers.length > 0 && item.key.evidence && item.key.explanation && item.key.skill && item.key.drill, item.id)
      if (item.options.length) for (const answer of item.key.answers) assert.ok(item.options.some(option => option.id === answer), item.id + ' ' + answer)
    }
    assert.equal(new Set(unit.clips.map(item => item.id)).size, unit.clips.length)
  }
  const numbers = demoUnits.flatMap(unit => unit.paper === 'reading' ? unit.questions.map(item => item.number) : [])
  assert.deepEqual(numbers, Array.from({ length: 56 }, (_, index) => index + 1))
})

test('C1 shared options, distinct answers and gap markers', () => {
  for (const unit of demoUnits) {
    const part = partSpec('c1', unit.paper, unit.part)!
    if (part.shared && part.options) {
      const first = JSON.stringify(unit.questions[0].options)
      for (const item of unit.questions) assert.equal(JSON.stringify(item.options), first)
    }
    if (part.distinct) {
      const size = part.distinct === true ? unit.questions.length : part.distinct
      for (let start = 0; start < unit.questions.length; start += size) {
        const group = unit.questions.slice(start, start + size).map(item => item.key.answers[0])
        assert.equal(new Set(group).size, group.length, 'Part ' + unit.part + ' ' + group.join(''))
      }
    }
    if (part.gaps) {
      const text = unit.passages.map(item => item.text).join('\n')
      for (const item of unit.questions) assert.equal(text.split('{{' + item.number + '}}').length - 1, 1, 'gap ' + item.number)
    }
  }
})

test('C1 passages and clips respect the length rules', () => {
  for (const unit of demoUnits) {
    const part = partSpec('c1', unit.paper, unit.part)!
    if (part.passageWords) {
      const total = unit.passages.reduce((sum, item) => sum + words(item.text), 0)
      assert.ok(inside(total, part.passageWords), unit.paper + ' ' + unit.part + ' has ' + total + ' words')
    }
    if (part.passages) assert.ok(inside(unit.passages.length, part.passages), 'passages in part ' + unit.part)
    if (part.passages && part.passages[1] > 1) unit.passages.forEach((item, index) => assert.equal(item.label, String.fromCharCode(65 + index)))
    if (part.clipWords) {
      assert.equal(unit.clips.length, part.clips)
      for (const item of unit.clips) {
        const count = words(item.lines.map(line => line.text).join(' '))
        assert.ok(inside(count, part.clipWords), item.id + ' has ' + count + ' words')
        const voices = new Set(item.lines.map(line => line.voice))
        assert.equal(voices.size, part.voices, item.id + ' voices')
      }
    }
    if (part.clipOf) unit.questions.forEach((item, index) => assert.equal(item.clip, unit.clips[clipIndex(part, index)].id, item.id))
    if (part.distinctSpeakers) assert.equal(new Set(unit.clips.map(item => item.lines[0].voice)).size, unit.clips.length)
    if (part.answerWords) for (const item of unit.questions) {
      for (const answer of item.key.answers) {
        const count = answer.split(/\s+/).length
        if (unit.paper === 'listening') assert.ok(inside(count, part.answerWords), item.id + ' ' + answer)
      }
    }
    if (part.kind === 'gap-fill') for (const item of unit.questions) assert.equal(item.prompt.split('______').length - 1, 1, item.id)
  }
})

test('C1 evidence and cues appear in the source text', () => {
  for (const unit of unitsOf('reading')) {
    const text = normal(unit.passages.map(item => item.text).join(' ')
      .replace(/\{\{(\d+)\}\}/g, (_match, number) => {
        const item = unit.questions.find(question => question.number === Number(number))
        const answer = item?.key.answers[0] ?? ''
        return item?.options.find(option => option.id === answer)?.text ?? answer
      }))
    for (const item of unit.questions) {
      if (unit.part === 4) { assert.ok(item.prompt.includes('{{' + item.number + '}}') && item.prompt.includes('\n') && item.stem && item.key.partial.length >= 2, item.id); continue }
      assert.ok(text.includes(normal(item.key.evidence).replace(/\s*\.\.\.\s*/g, ' ').replace(/\s+/g, ' ')) || item.key.evidence.split(/\.{3}|…/).every(piece => text.includes(normal(piece))), 'Reading ' + item.id + ': ' + item.key.evidence)
    }
  }
  for (const unit of unitsOf('listening')) for (const item of unit.questions) {
    const clip = unit.clips.find(candidate => candidate.id === item.clip)!
    const cue = normal(item.key.cue!.split(/\.{3}|…/)[0])
    assert.ok(clip.lines.some(line => normal(line.text).includes(cue)), 'Listening ' + item.id + ': ' + cue)
  }
})

test('C1 key word transformations carry a key word and two partial segments', () => {
  for (const item of unitsOf('reading')[3].questions) {
    assert.equal(item.key.partial.filter(Boolean).length >= 2, true)
    assert.ok(item.stem === item.stem?.toUpperCase())
    const keyWord = item.stem!.toLowerCase()
    // Contractions of the key word (mustn’t) count as the key word.
    assert.ok(item.key.answers.every(answer => answer === answer.toLowerCase() && answer.split(' ').some(word => word === keyWord || word.startsWith(keyWord.slice(0, 4)) && word.includes('’'))), item.id)
  }
  for (const item of unitsOf('reading')[2].questions) assert.ok(item.stem === item.stem?.toUpperCase() && !item.key.answers.includes(item.stem!.toLowerCase()))
})

test('C1 demo awards the maximum marks per skill', () => {
  const totals = new Map<Skill, number>()
  for (const unit of [...unitsOf('reading'), ...unitsOf('listening')]) {
    const answers = Object.fromEntries(unit.questions.map(item => [taskKey(unit.paper, unit.part, item.id), item.key.answers[0]]))
    const report = gradeObjective(unit, answers)
    assert.equal(report.points, report.max, unit.paper + ' ' + unit.part)
    // The C1 marks per question come from the part specification.
    const { skill, marks } = partSpec('c1', unit.paper, unit.part)!
    totals.set(skill!, (totals.get(skill!) ?? 0) + unit.questions.length * marks)
  }
  assert.equal(totals.get('Reading'), spec.skillMax.Reading)
  assert.equal(totals.get('Use of English'), spec.skillMax['Use of English'])
  assert.equal(totals.get('Listening'), spec.skillMax.Listening)
})

test('C1 writing and speaking tasks follow the format', () => {
  const [essay, choice] = unitsOf('writing')
  assert.equal(essay.writing.length, 1)
  assert.equal(essay.writing[0].id, 'essay')
  assert.equal(essay.writing[0].points.length, 3)
  assert.equal(choice.writing.length, 3)
  assert.equal(new Set(choice.writing.map(task => task.id)).size, 3)
  assert.equal(new Set(choice.writing.map(task => task.genre)).size, 3)
  for (const task of choice.writing) { assert.ok(spec.papers.writing.parts[1].writing!.genres.includes(task.genre)); assert.ok(inside(task.points.length, [2, 3])) }
  const [interview, long, collaborative, discussion] = unitsOf('speaking').map(unit => unit.speaking!)
  assert.equal(interview.questions.length, 3)
  assert.equal(long.photos.length, 6)
  assert.equal(long.visuals.length, 6)
  assert.ok(long.question && long.decision && long.followUp)
  assert.equal(collaborative.ideas.length, 5)
  for (const idea of collaborative.ideas) assert.ok(inside(wordCount(idea), [2, 6]), idea)
  assert.ok(wordCount(collaborative.question) <= 18)
  assert.ok(collaborative.decision)
  assert.equal(discussion.questions.length, 3)
})

test('C1 scripted partner covers every dialogue and partner phase', () => {
  const phases = phasesFor('c1', unitsOf('speaking'))
  const needed = phases.filter(phase => phase.kind === 'dialogue' || phase.kind === 'partner')
  assert.deepEqual(needed.map(phase => phase.id).sort(), ['2-1', '3-1', '3-2', '4-0', '4-1', '4-2', '4-3'])
  for (const phase of needed) {
    const replies = demoExchanges[phase.id]
    assert.ok(replies?.length, phase.id)
    const expected = phase.id === '3-1' ? 4 : phase.id === '2-1' ? 1 : 2
    assert.equal(replies.length, expected, phase.id)
    for (const reply of replies) {
      const count = wordCount(reply)
      assert.ok(phase.id === '2-1' ? inside(count, [60, 110]) : inside(count, [15, 60]), phase.id + ' ' + count)
    }
  }
})
