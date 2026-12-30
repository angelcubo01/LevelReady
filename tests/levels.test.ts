import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { overallScore, scoreScale, type Paper, type Skill } from '../lib/exam'
import {
  clipIndex, currentDemoPath, demoMediaPath, introPath, legacyB2Names, LEVEL_IDS, LEVELS, levelOverall, levelScale,
  partSpec, skillParts, skillsOf, speakingTotal,
} from '../lib/levels'
import { introSpeechEnd, cueStart, questionStart } from '../lib/listening'
import { phasesFor } from '../lib/speaking-levels'
import { readWave } from '../lib/wave'
import { demoUnitsFor } from '../lib/demo/registry'
import { demoNotesEs } from '../lib/demo/feedback-es'

const papers: Paper[] = ['reading', 'writing', 'listening', 'speaking']

test('all bundled objective questions have Spanish feedback with their original answer choices', () => {
  for (const level of LEVEL_IDS) for (const unit of demoUnitsFor(level)) for (const question of unit.questions) {
    const notes = demoNotesEs(level, unit.paper, question.number)
    assert.ok(notes?.[0], `${level} ${unit.paper} ${question.number}`)
    assert.notEqual(notes[0], question.key.explanation)
    if (question.key.distractors) assert.ok(notes[1], `${level} ${unit.paper} ${question.number} distractors`)
  }
})

test('each level has the official number of parts, questions and minutes', () => {
  const shape = (id: 'b1' | 'b2' | 'c1') => Object.fromEntries(papers.map(paper => {
    const spec = LEVELS[id].papers[paper]
    return [paper, [spec.parts.length, spec.parts.reduce((sum, item) => sum + item.questions, 0), spec.minutes]]
  }))
  assert.deepEqual(shape('b1'), { reading: [6, 32, 45], writing: [2, 0, 45], listening: [4, 25, 30], speaking: [4, 0, 12] })
  assert.deepEqual(shape('b2'), { reading: [7, 52, 75], writing: [2, 0, 80], listening: [4, 30, 40], speaking: [4, 0, 14] })
  assert.deepEqual(shape('c1'), { reading: [8, 56, 90], writing: [2, 0, 90], listening: [4, 30, 40], speaking: [4, 0, 15] })
})

test('question numbers run on through each paper and marks add up to every skill maximum', () => {
  for (const id of LEVEL_IDS) {
    const level = LEVELS[id]
    for (const paper of papers) {
      let next = 1
      for (const part of level.papers[paper].parts) {
        if (!part.questions) continue
        assert.equal(part.first, next, id + ' ' + paper + ' part ' + part.part)
        next += part.questions
      }
    }
    for (const skill of level.skills) {
      if (skill === 'Writing' || skill === 'Speaking') continue
      const marks = papers.flatMap(paper => level.papers[paper].parts).filter(part => part.skill === skill)
        .reduce((sum, part) => sum + part.questions * part.marks, 0)
      assert.equal(marks, level.skillMax[skill], id + ' ' + skill)
    }
  }
})

test('every marked part is assigned to a skill that the level reports', () => {
  for (const id of LEVEL_IDS) {
    const level = LEVELS[id]
    // Speaking is marked as a whole against its criteria, not part by part.
    for (const paper of papers.filter(item => item !== 'speaking')) {
      for (const part of level.papers[paper].parts) assert.ok(part.skill && level.skills.includes(part.skill), id + ' ' + paper + part.part)
      assert.deepEqual(skillsOf(id, paper).sort(), [...new Set(level.papers[paper].parts.map(part => part.skill!))].sort())
    }
    assert.deepEqual(skillsOf(id, 'speaking'), [])
  }
  assert.deepEqual(skillParts('b2', 'reading', 'Reading'), [1, 5, 6, 7])
  assert.deepEqual(skillParts('b2', 'reading', 'Use of English'), [2, 3, 4])
  assert.deepEqual(skillParts('c1', 'reading', 'Reading'), [1, 5, 6, 7, 8])
  assert.deepEqual(skillParts('b1', 'reading', 'Reading'), [1, 2, 3, 4, 5, 6])
})

test('B2 scores are identical to the single-level implementation', () => {
  const skills: Skill[] = ['Reading', 'Use of English', 'Writing', 'Listening', 'Speaking']
  for (const skill of skills) {
    for (let raw = 0; raw <= LEVELS.b2.skillMax[skill]!; raw++) assert.deepEqual(levelScale('b2', skill, raw), scoreScale(skill, raw), skill + ' ' + raw)
  }
  const scores = skills.map((skill, index) => scoreScale(skill, [30, 20, 28, 22, 40][index]))
  assert.deepEqual(levelOverall('b2', scores), overallScore(scores))
  assert.equal(levelOverall('b2', scores.slice(1)).overall, null)
})

test('B1 and C1 scales are monotonic and end at their ceilings', () => {
  for (const id of ['b1', 'c1'] as const) {
    const level = LEVELS[id]
    for (const skill of level.skills) {
      let previous = -1
      for (let raw = 0; raw <= level.skillMax[skill]!; raw++) {
        const score = levelScale(id, skill, raw)
        assert.ok((score.scale ?? 0) >= previous, id + ' ' + skill + ' ' + raw)
        previous = score.scale ?? previous
      }
      assert.equal(levelScale(id, skill, level.skillMax[skill]!).scale, level.scaleTop)
      assert.equal(levelScale(id, skill, 0).scale, null)
    }
  }
  const grades = (id: 'b1' | 'c1', scale: number) => levelOverall(id, LEVELS[id].skills.map(skill => ({ skill, raw: 0, max: 0, scale, outside: false })))
  assert.equal(grades('b1', 145).grade, 'Grade C · B1')
  assert.equal(grades('c1', 185).grade, 'Grade C · C1')
  assert.equal(levelOverall('b1', []).overall, null)
})

test('speaking totals use each level’s weights and need evidence for every criterion', () => {
  for (const id of LEVEL_IDS) {
    const level = LEVELS[id]
    const full = level.speakingCriteria.map(name => ({ name, score: 5 }))
    assert.equal(speakingTotal(id, full), level.speakingMax, id)
    assert.equal(speakingTotal(id, [...full.slice(1), { name: full[0].name, score: null }]), null)
  }
})

test('Speaking phases follow the task type, not the part number', () => {
  const unit = (part: number) => ({ part, speaking: { question: 'Q', followUp: 'F', decision: 'D', questions: ['a', 'b', 'c'], photos: [], visuals: [], ideas: [] } })
  const run = (id: 'b1' | 'b2' | 'c1') => phasesFor(id, [1, 2, 3, 4].map(unit))
  assert.deepEqual(run('b2').filter(item => item.part === 2).map(item => item.kind), ['answer', 'partner', 'answer'])
  assert.deepEqual(run('b1').filter(item => item.part === 2).map(item => [item.kind, item.photoCount]), [['answer', 1], ['partner', 1]])
  assert.deepEqual(run('b1').filter(item => item.part === 3).map(item => item.kind), ['prepare', 'dialogue', 'dialogue'])
  assert.deepEqual(run('c1').filter(item => item.part === 2).map(item => item.photoCount), [3, 3, 3])
  assert.deepEqual(run('c1').filter(item => item.part === 3).map(item => item.seconds), [15, 120, 60])
  for (const id of LEVEL_IDS) assert.equal(new Set(run(id).map(item => item.id)).size, run(id).length)
})

test('recordings map to their questions as each part requires', () => {
  const part = (id: 'b1' | 'b2' | 'c1', number: number) => partSpec(id, 'listening', number)!
  assert.deepEqual([0, 1, 2, 3].map(i => clipIndex(part('c1', 1), i)), [0, 0, 1, 1])
  assert.deepEqual([0, 4, 5, 9].map(i => clipIndex(part('c1', 4), i)), [0, 4, 0, 4])
  assert.deepEqual([0, 3, 7].map(i => clipIndex(part('b2', 1), i)), [0, 3, 7])
  assert.equal(clipIndex(part('b2', 4), 6), 0)
})

test('demo files live in one folder per level and old B2 URLs still resolve', () => {
  assert.equal(demoMediaPath('c1', 'photo-2.webp'), '/demo/c1/photo-2.webp')
  assert.equal(introPath('b1', 3), '/demo/b1/intro-3.wav')
  assert.equal(currentDemoPath('/demo/market.wav'), '/demo/b2/market.wav')
  assert.equal(currentDemoPath('/intro-2.wav'), '/demo/b2/intro-2.wav')
  assert.equal(currentDemoPath('/demo/c1/talk.wav'), '/demo/c1/talk.wav')
  for (const name of legacyB2Names) assert.ok(existsSync(join('public', 'demo', 'b2', name + '.wav')), name)
  assert.ok(existsSync('public/demo/b2/speaking-photos.webp'))
  assert.equal(existsSync('public/demo/market.wav'), false)
})

test('all twelve openings keep two seconds of silence and a gentle cue', () => {
  const bytes = (seconds: number) => Math.round(seconds * 48000)
  for (const id of LEVEL_IDS) {
    for (const part of [1, 2, 3, 4]) {
      const intro = readWave(readFileSync(join('public', introPath(id, part))))
      assert.equal(intro.sampleRate, 24000)
      assert.equal(intro.pcm.length, bytes(questionStart))
      const silence = intro.pcm.subarray(bytes(introSpeechEnd), bytes(cueStart))
      assert.equal(silence.length, 96000)
      assert.ok(silence.every(value => !value), id + part)
      const cue = intro.pcm.subarray(bytes(cueStart))
      let max = 0
      for (let i = 0; i < cue.length; i += 2) max = Math.max(max, Math.abs(cue.readInt16LE(i)))
      assert.ok(max > 500 && max < 3000)
      assert.equal(cue.readInt16LE(cue.length - 2), 0)
    }
  }
})

test('speech is slower for B1 and quicker for C1 than for B2', () => {
  assert.ok(LEVELS.b1.speech.pace < LEVELS.b2.speech.pace && LEVELS.b2.speech.pace < LEVELS.c1.speech.pace)
  assert.ok(LEVELS.b1.speech.gap > LEVELS.b2.speech.gap && LEVELS.b2.speech.gap > LEVELS.c1.speech.gap)
  assert.deepEqual(LEVELS.b2.speech, { pace: 1, gap: 0.22 })
})
