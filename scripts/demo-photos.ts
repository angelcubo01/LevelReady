import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import OpenAI from 'openai'
import { openAIKeyPattern, windowsProtection } from '../lib/multiacademy/secrets'

// Creates the Speaking photographs bundled with the B1 and C1 demos from the
// scene descriptions in each demo. One 1024×1024 low-quality image costs about
// €0.04, so the run stops before it can pass the cap. It never prints the key.
// Usage: npm run demo:photos -- [--dry-run] [b1|c1]
const cap = Number(process.env.DEMO_PHOTO_CAP_EUR ?? 0.5)
const unitCost = 0.044 // matches generateSpeakingPhoto() in lib/ai.ts for gpt-image at low quality
const root = process.cwd()
const model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare'
const args = process.argv.slice(2)
const dry = args.includes('--dry-run')
const only = args.find(item => item === 'b1' || item === 'c1')

function savedKey() {
  const fromEnvironment = process.env.OPENAI_API_KEY?.trim()
  if (fromEnvironment) return fromEnvironment
  const file = resolve(root, process.env.B2_DATA_DIR ?? process.env.LEVELREADY_DATA_DIR ?? 'data', 'api-key.dpapi')
  if (process.platform !== 'win32' || !existsSync(file)) return ''
  try { return windowsProtection(readFileSync(file, 'utf8'), true) } catch { return '' }
}

const scene = (description: string) =>
  'Create a realistic editorial photograph for an English speaking exercise. Natural lighting, relevant details visible, realistic adults. No text, logo, watermark, grid or border. Scene: ' + description

async function main() {
  const jobs: { level: 'b1' | 'c1'; number: number; description: string }[] = []
  for (const level of (only ? [only] : ['b1', 'c1']) as ('b1' | 'c1')[]) {
    const demo = await import('../lib/demo/' + level + '/index.ts') as { demoUnits: { paper: string; speaking?: { photos: string[] } }[] }
    const photos = demo.demoUnits.flatMap(unit => unit.paper === 'speaking' ? unit.speaking?.photos ?? [] : [])
    photos.forEach((description, index) => jobs.push({ level, number: index + 1, description }))
  }
  const target = (job: { level: string; number: number }) => join(root, 'public', 'demo', job.level, 'photo-' + job.number + '.webp')
  const pending = jobs.filter(job => !existsSync(target(job)))
  const estimate = pending.length * unitCost
  console.log(pending.length + ' photographs to create (' + (jobs.length - pending.length) + ' already exist). Estimated cost €' + estimate.toFixed(2) + ', cap €' + cap.toFixed(2) + '.')
  for (const job of pending) console.log(' ', job.level, job.number, '·', job.description)
  if (dry || !pending.length) return
  if (estimate > cap) throw new Error('The estimate is above the cap. Raise DEMO_PHOTO_CAP_EUR or create fewer photographs.')
  const apiKey = savedKey()
  if (!openAIKeyPattern.test(apiKey)) throw new Error('No OpenAI key is available. Save one in the app or set OPENAI_API_KEY.')
  const client = new OpenAI({ apiKey, maxRetries: 0, timeout: 120_000 })
  for (const level of new Set(pending.map(job => job.level))) mkdirSync(join(root, 'public', 'demo', level), { recursive: true })
  let spent = 0
  for (const job of pending) {
    if (spent + unitCost > cap) throw new Error('Stopped before passing the €' + cap.toFixed(2) + ' cap.')
    // Count the attempt before the call: a failed request may still be billed.
    spent += unitCost
    const response = await client.images.generate({ model, size: '1024x1024', quality: 'low', output_format: 'webp', prompt: scene(job.description) })
    const encoded = response.data?.[0]?.b64_json
    if (!encoded) throw new Error('The provider did not return an image for ' + job.level + ' photo ' + job.number + '.')
    writeFileSync(target(job), Buffer.from(encoded, 'base64'))
    console.log('saved', job.level, job.number, '· about €' + spent.toFixed(2) + ' so far')
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : 'Photo generation failed.'); process.exitCode = 1 })
