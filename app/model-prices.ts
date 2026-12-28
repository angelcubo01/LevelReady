import type { Job, ModelCard, Price } from '../lib/catalogue'

/** "$2.50 in · $10 out" style text for one price block, or '' when the price is unknown. */
export function prices(rate: Price) {
  return [rate.input != null && '$' + rate.input + ' in', rate.output != null && '$' + rate.output + ' out',
    rate.cached != null && '$' + rate.cached + ' cached'].filter(Boolean).join(' · ')
}

/** The price lines to show for a model in a given task. */
export function tariff(card: ModelCard, job: Job) {
  if (job === 'transcription' && card.minute != null) return ['$' + card.minute + ' per minute']
  const result = []
  if (job === 'images' && prices(card.image)) result.push('Image ' + prices(card.image))
  if (['realtime', 'synthesis', 'transcription', 'audioReview'].includes(job) && prices(card.audio)) result.push('Audio ' + prices(card.audio))
  if (prices(card.text)) result.push((job === 'audioReview' && !prices(card.audio) ? 'Text and audio ' : 'Text ') + prices(card.text))
  return result.length ? result : ['Price unavailable · budget estimate only']
}

/** Link to the model's public rates page. */
export function ratesUrl(card: ModelCard) {
  return 'https://developers.openai.com/api/docs/models/' + card.id.replace(/-\d{4}-\d{2}-\d{2}$/, '')
}
