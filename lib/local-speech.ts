import { fork, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'
import { AppError } from './db'
import { localVoicesInstalled } from './models'

// Serial requests keep CPU use bounded and let the next turn reuse the model.
let worker: ChildProcess | undefined
let idle: NodeJS.Timeout | undefined
let queue = Promise.resolve()

function processLine(text: string, voice: number) {
  if (!localVoicesInstalled()) throw new AppError(409, 'Install local voices or choose a different voice model in Settings.')
  clearTimeout(idle)
  if (!worker?.connected) {
    worker = fork(/* turbopackIgnore: true */ resolve(process.cwd(), 'tools', 'voices', 'worker.mjs'), [], {
      execArgv: [], serialization: 'advanced', silent: true, env: { ...process.env, OPENAI_API_KEY: '' },
    })
    worker.stdout?.resume()
    worker.stderr?.resume()
  }
  const child = worker
  return new Promise<Buffer>((accept, reject) => {
    const timeout = setTimeout(fail, 240_000)
    function cleanup() {
      clearTimeout(timeout)
      child.off('message', receive)
      child.off('exit', fail)
      child.off('error', fail)
    }
    function fail() {
      cleanup()
      worker = undefined
      child.kill()
      reject(new AppError(503, 'Local speech failed. Check your voice installation and try again. No paid voice was used.'))
    }
    function receive(message: { pcm?: Buffer }) {
      if (!message.pcm?.length) return fail()
      cleanup()
      idle = setTimeout(() => { child.kill(); worker = undefined }, 90_000)
      idle.unref()
      accept(message.pcm)
    }
    child.once('message', receive)
    child.once('error', fail)
    child.once('exit', fail)
    child.send({ text, voice })
  })
}

export function localSpeech(text: string, voice: number) {
  const result = queue.then(() => processLine(text, voice))
  queue = result.then(() => {}, () => {})
  return result
}
