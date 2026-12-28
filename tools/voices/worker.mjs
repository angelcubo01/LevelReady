import { render } from './engine.mjs'

if (!process.send) {
  await render('Ready for your next question?', 0)
  console.log('Local voices are ready. Select Kokoro in Settings under Listening and recorded voices.')
} else {
  process.on('disconnect', () => process.exit(0))
  process.on('message', async ({ text, voice }) => {
    try { process.send({ pcm: await render(text, voice) }) }
    catch { process.send({ error: true }) }
  })
}
