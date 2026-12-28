export const localModel = 'kokoro-local'
export const jobs = {
  text: 'Exercise generation',
  reviewer: 'Answer checks and Writing feedback',
  synthesis: 'Listening and recorded voices',
  realtime: 'Live Speaking',
  transcription: 'Speaking transcription',
  audioReview: 'Speaking and pronunciation assessment',
  images: 'Speaking photographs',
} as const
export type Job = keyof typeof jobs
export const jobIds = Object.keys(jobs) as Job[]
export type Choices = Record<Job, string>
export type Price = { input?: number; output?: number; cached?: number }
export type ModelCard = {
  id: string; jobs: Job[]; text: Price; image: Price; audio: Price; minute?: number
  reasoning: boolean; date: string; speech: boolean
}
export type Catalogue = {
  localVoices: boolean; cards: ModelCard[]; refreshed: string | null; available: number; choices: Choices; defaults: Choices
}

// /v1/models supplies availability only. Match the exact endpoint and modalities
// required by the app against the public Markdown specification for this model.
export function readSpec(id: string, markdown: string, date: string): ModelCard | undefined {
  const lines = markdown.replaceAll('`', '').split(/\r?\n/).map(line => line.trim())
  if (!lines.includes('Model ID: ' + id)) return
  const supports = (endpoint: string) => lines.some(line => line.includes('| v1/' + endpoint + ' | Supported |'))
  const modalities = (kind: string) => lines.find(line => line.startsWith('- ' + kind + ' modalities:'))?.split(': ')[1]?.split(', ') ?? []
  const input = modalities('Input'), output = modalities('Output')
  const jobs: Job[] = []
  if (supports('responses') && lines.includes('- structured_outputs') && input.includes('text') && output.includes('text')) {
    jobs.push('text', 'reviewer')
    if (input.includes('audio')) jobs.push('audioReview')
  }
  if (supports('realtime') && input.includes('audio') && input.includes('text') && output.includes('audio')) jobs.push('realtime', 'synthesis')
  const speech = supports('audio/speech') && output.includes('audio') && input.includes('text')
  if (speech && !jobs.includes('synthesis')) jobs.push('synthesis')
  if (supports('audio/transcriptions') && input.includes('audio') && output.includes('text') && !id.includes('diarize')) jobs.push('transcription')
  if (supports('images/generations') && output.includes('image') && id.startsWith('gpt-image-')) jobs.push('images')
  if (!jobs.length) return
  const card: ModelCard = { id, jobs, text: {}, image: {}, audio: {}, reasoning: lines.includes('- Reasoning token support'), speech, date }
  let section = ''
  for (const line of lines) {
    if (line.startsWith('#')) section = line.toLowerCase()
    const match = line.match(/^\| (.+?) \| \$([\d.]+) \| (1M tokens|minute) \|$/)
    if (!match) continue
    const [, name, cost, unit] = match
    const value = Number(cost)
    if (!Number.isFinite(value)) continue
    if (unit === 'minute' && name === 'Price' && section.includes('transcription')) card.minute = value
    if (unit !== '1M tokens') continue
    const metric = name.toLowerCase()
    const type = section === '### transcription' ? metric.split(' ')[0] : section.match(/^### (audio|text|image) tokens$/)?.[1]
    if (type !== 'audio' && type !== 'image' && type !== 'text') continue
    const field = metric === 'cached input' ? 'cached' : metric.endsWith('output') ? 'output' : metric.endsWith('input') ? 'input' : null
    if (field) card[type][field] ??= value
  }
  return card
}
