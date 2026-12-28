import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wordCount, type Unit } from '../lib/exam'
import { LEVELS, countsFor, requirePart, type PartSpec } from '../lib/levels'
import { phasesFor } from '../lib/speaking-levels'
import { demoExchanges, demoUnits } from '../lib/demo/b1'

const spec = LEVELS.b1
const within = (value: number, [low, high]: readonly [number, number]) => value >= low && value <= high
const cleaned = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
const units = (paper: Unit['paper']) => demoUnits.filter(unit => unit.paper === paper)
const specOf = (unit: Unit): PartSpec => requirePart('b1', unit.paper, unit.part)
const plain = (text: string) => text.replace(/\{\{\d+\}\}/g, ' ')

test('B1 demo has the format of the level', () => {
  assert.deepEqual(['reading', 'writing', 'listening', 'speaking'].map(paper => units(paper as Unit['paper']).length), [6, 2, 4, 4])
  assert.deepEqual(demoUnits.map(unit => unit.paper), ['reading', 'reading', 'reading', 'reading', 'reading', 'reading', 'writing', 'writing',
    'listening', 'listening', 'listening', 'listening', 'speaking', 'speaking', 'speaking', 'speaking'])
  for (const paper of ['reading', 'listening'] as const) {
    assert.deepEqual(units(paper).map(unit => unit.questions.length), countsFor('b1', paper))
  }
  for (const unit of demoUnits) {
    assert.equal(unit.part, units(unit.paper).indexOf(unit) + 1)
    assert.equal(unit.title, specOf(unit).title)
    assert.ok(unit.instructions.length > 10)
  }
})

test('B1 questions are numbered, unique and keyed to their options', () => {
  for (const paper of ['reading', 'listening'] as const) {
    const numbers = units(paper).flatMap(unit => unit.questions.map(item => item.number))
    assert.deepEqual(numbers, numbers.map((_, index) => index + 1))
  }
  const ids = demoUnits.flatMap(unit => unit.questions.map(item => unit.paper + unit.part + item.id))
  assert.equal(new Set(ids).size, ids.length)
  for (const unit of demoUnits.filter(item => item.questions.length)) {
    const part = specOf(unit)
    for (const item of unit.questions) {
      assert.equal(item.options.length, part.options, 'options of question ' + item.number)
      assert.ok(item.key.answers.length > 0)
      if (part.options) for (const answer of item.key.answers) assert.ok(item.options.some(option => option.id === answer), 'answer ' + answer + ' of ' + item.number)
      for (const field of ['evidence', 'explanation', 'skill', 'drill'] as const) assert.ok(item.key[field].trim(), field + ' of ' + item.number)
      assert.equal(item.key.answers.some(answer => answer !== answer.trim()), false)
    }
    if (part.distinct === true) {
      const answers = unit.questions.map(item => item.key.answers[0])
      assert.equal(new Set(answers).size, answers.length, 'distinct answers in ' + part.kind)
    }
    if (part.shared) {
      const first = JSON.stringify(unit.questions[0].options)
      assert.ok(unit.questions.every(item => JSON.stringify(item.options) === first))
    }
  }
})

test('B1 reading passages, gaps and evidence', () => {
  for (const unit of units('reading')) {
    const part = specOf(unit)
    assert.ok(within(unit.passages.length, part.passages ?? [0, 0]), 'passage count of part ' + unit.part)
    const total = unit.passages.reduce((sum, item) => sum + wordCount(plain(item.text)), 0)
    if (part.passageWords) assert.ok(within(total, part.passageWords), 'passage words ' + total + ' in part ' + unit.part)
    if (part.gaps) {
      const text = unit.passages[0].text
      for (const item of unit.questions) assert.ok(text.includes('{{' + item.number + '}}'), 'gap ' + item.number)
      assert.equal(text.match(/\{\{\d+\}\}/g)?.length, unit.questions.length)
    }
    if (part.promptWords) for (const item of unit.questions) {
      const message = part.kind === 'short-texts' ? item.prompt.split('\n').slice(1, -1).join(' ') : item.prompt
      assert.ok(within(wordCount(message), part.promptWords), 'prompt words ' + wordCount(message) + ' in question ' + item.number)
    }
    const labels = unit.passages.map(item => item.label)
    if (part.kind === 'people-matching') {
      assert.deepEqual(labels, 'ABCDEFGH'.split(''))
      assert.deepEqual(unit.questions[0].options.map(option => option.text), labels.map(label => 'Text ' + label))
    }
    if (part.kind === 'short-texts') assert.equal(unit.passages.length, 0)
    const everything = cleaned(unit.passages.map(item => item.text).join('\n') + '\n' + unit.questions.map(item => item.prompt + '\n' + item.options.map(option => option.text).join('\n')).join('\n'))
    for (const item of unit.questions) {
      const evidence = cleaned(item.key.evidence)
      const wanted = part.kind === 'open-cloze' || part.kind === 'mc-cloze' ? evidence : evidence
      assert.ok(cleaned(plain(everything)).includes(cleaned(wanted)) || everything.includes(wanted)
        || cleaned(unit.passages.map(passage => passage.text.replace(/\{\{(\d+)\}\}/g, (_m, n) => {
          const found = unit.questions.find(question => question.number === Number(n))!
          const answer = found.key.answers[0]
          return found.options.find(option => option.id === answer)?.text ?? answer
        })).join('\n') + '\n' + unit.questions.flatMap(question => question.options.filter(option => question.key.answers.includes(option.id)).map(option => option.text)).join('\n')).includes(evidence),
      'evidence of question ' + item.number + ': ' + item.key.evidence)
    }
  }
})

test('B1 gapped text and cloze keys are consistent once the answers are inserted', () => {
  const filled = (unit: Unit) => cleaned(unit.passages[0].text.replace(/\{\{(\d+)\}\}/g, (_m, n) => {
    const item = unit.questions.find(question => question.number === Number(n))!
    const answer = item.key.answers[0]
    return item.options.find(option => option.id === answer)?.text ?? answer
  }))
  for (const unit of units('reading').filter(item => [4, 5, 6].includes(item.part))) {
    const text = filled(unit)
    for (const item of unit.questions) assert.ok(text.includes(cleaned(item.key.evidence)), 'evidence of question ' + item.number + ' in the completed text')
  }
})

test('B1 listening scripts, clips and cues', () => {
  for (const unit of units('listening')) {
    const part = specOf(unit)
    assert.equal(unit.clips.length, part.clips)
    assert.equal(new Set(unit.clips.map(clip => clip.id)).size, unit.clips.length)
    for (const clip of unit.clips) {
      const words = clip.lines.reduce((sum, line) => sum + wordCount(line.text), 0)
      assert.ok(within(words, part.clipWords!), clip.id + ' has ' + words + ' words')
      const voices = new Set(clip.lines.map(line => line.voice))
      assert.ok(clip.lines.every(line => line.voice >= 0 && line.voice <= 4))
      if (part.voicesUpTo) assert.ok(voices.size >= 1 && voices.size <= part.voices!, clip.id + ' voices')
      else assert.equal(voices.size, part.voices, clip.id + ' voices')
    }
    unit.questions.forEach((item, index) => {
      const clipId = unit.clips[part.clipOf === 'each' ? index : 0].id
      assert.equal(item.clip, clipId)
      const cue = cleaned(item.key.cue ?? '')
      assert.ok(cue, 'cue of question ' + item.number)
      assert.ok(unit.clips.find(clip => clip.id === clipId)!.lines.some(line => cleaned(line.text).includes(cue)), 'cue of question ' + item.number + ' is not in one line')
    })
    if (part.kind === 'gap-fill') {
      let last = -1
      const script = unit.clips[0].lines.map(line => cleaned(line.text))
      for (const item of unit.questions) {
        assert.equal(item.prompt.match(/______/g)?.length, 1)
        assert.equal(item.options.length, 0)
        for (const answer of item.key.answers) assert.equal(answer, answer.toLowerCase())
        assert.ok(within(item.key.answers[0].split(/\s+/).length, part.answerWords!) || /^\d/.test(item.key.answers[0]))
        const position = script.join(' ').indexOf(cleaned(item.key.cue!))
        assert.ok(position > last, 'gap-fill order at question ' + item.number)
        last = position
      }
    }
  }
})

test('B1 writing tasks', () => {
  const [email, choice] = units('writing')
  assert.equal(email.writing.length, 1)
  assert.equal(email.writing[0].id, 'email')
  assert.equal(email.writing[0].points.length, 4)
  assert.deepEqual(choice.writing.map(task => task.id), ['article', 'story'])
  assert.ok(choice.writing.every(task => task.points.length >= 2 && task.points.length <= 3))
  assert.ok(choice.writing[1].prompt.includes('When Maria opened the door'))
  for (const unit of [email, choice]) {
    assert.ok(unit.instructions.includes('80'))
    for (const task of unit.writing) assert.ok(task.prompt && task.title && task.genre)
  }
})

test('B1 speaking tasks and partner replies', () => {
  const [interview, photos, collaborative, discussion] = units('speaking').map(unit => unit.speaking!)
  assert.equal(interview.questions.length, 3)
  assert.equal(discussion.questions.length, 3)
  assert.equal(interview.followUp + interview.decision, '')
  assert.equal(collaborative.ideas.length, 5)
  assert.ok(collaborative.ideas.every(idea => within(wordCount(idea), [2, 6])))
  assert.ok(wordCount(collaborative.question) <= 18)
  assert.ok(collaborative.decision)
  assert.equal(collaborative.photos.length, 0)
  assert.equal(photos.photos.length, 2)
  assert.equal(photos.visuals.length, 2)
  assert.deepEqual(photos.visuals.map(media => media.url), ['/demo/b1/photo-1.webp', '/demo/b1/photo-2.webp'])
  assert.ok(photos.question && photos.decision)
  const phases = phasesFor('b1', units('speaking'))
  assert.equal(phases.length, 4 + 2 + 3 + 4)
  for (const phase of phases.filter(item => item.kind === 'dialogue' || item.kind === 'partner')) {
    const replies = demoExchanges[phase.id]
    assert.ok(replies?.length, 'partner replies for phase ' + phase.id)
    assert.equal(replies.length, phase.kind === 'partner' ? 1 : 2)
    for (const reply of replies) assert.ok(within(wordCount(reply), phase.kind === 'partner' ? [60, 90] : [12, 45]), 'reply length in ' + phase.id + ': ' + wordCount(reply))
  }
  assert.deepEqual(Object.keys(demoExchanges).sort(), ['2-1', '3-1', '3-2', '4-0', '4-1', '4-2', '4-3'])
  assert.equal(spec.papers.speaking.parts.length, 4)
})
