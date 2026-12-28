import { createHash } from 'node:crypto'
import { unitsFor, type Paper } from './exam'

// Each subject is broad enough for a discussion, a text or a pair of photos.
const subjects = [
  'coastal wildlife', 'street photography', 'travelling by train', 'baking bread',
  'independent cinemas', 'team sports', 'looking after pets', 'fashion design',
  'working in a hotel', 'learning a musical instrument', 'life on a farm', 'theatre backstage',
  'weather and outdoor plans', 'moving house', 'science exhibitions', 'family celebrations',
  'learning a foreign language', 'mountain walks', 'online shopping', 'sleep and daily routines',
  'urban cycling', 'radio broadcasting', 'historic buildings', 'plastic packaging',
  'street food', 'working from home', 'dancing', 'first experiences of driving',
  'wild camping', 'making friends abroad', 'book clubs', 'digital games',
  'working at an airport', 'growing fruit', 'newspaper journalism', 'swimming',
  'keeping in touch with relatives', 'saving for a big purchase', 'painting portraits',
  'local festivals', 'space exploration', 'sharing a flat', 'wedding planning',
  'sailing', 'museum collections', 'using maps', 'children’s playgrounds', 'job interviews',
]

function topicCount(paper: Paper, part: number) {
  if (paper === 'listening' && part === 1) return 8
  if (paper === 'reading' && part === 4) return 6
  if (paper === 'writing' && part === 2) return 3
  if (paper === 'speaking' && part === 1) return 4
  if (paper === 'speaking' && part === 2) return 2
  return 1
}

// The run ID fixes the shuffle before any parallel job starts. Retries and
// restarts pick the same slice without needing another provider request.
export function topicsFor(runId: string, paper: Paper, part: number) {
  const shuffled = subjects.map(subject => ({
    subject, order: createHash('sha256').update(runId + ':' + subject).digest('hex'),
  })).sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : 0)
  let start = 0
  for (const unit of unitsFor({ mode: 'exam' })) {
    const count = topicCount(unit.paper, unit.part)
    if (unit.paper === paper && unit.part === part) {
      if (start + count > shuffled.length) throw new Error('Insufficient subjects for this exam')
      return shuffled.slice(start, start + count).map(item => item.subject)
    }
    start += count
  }
  throw new Error('Unknown exam part')
}
