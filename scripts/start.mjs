import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const port = Number(process.env.PORT || 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
const host = '127.0.0.1'
const url = 'http://' + host + ':' + port

async function running() {
  try {
    const response = await fetch(url + '/api/status', { signal: AbortSignal.timeout(2500), redirect: 'manual' })
    const body = await response.json().catch(() => null)
    if (body?.app !== 'LevelReady') throw new Error('Port ' + port + ' is in use. Close the other app or choose another PORT.')
    return true
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false
    throw error
  }
}

function openBrowser() {
  console.log('LevelReady is running at ' + url)
  if (process.env.B2_NO_BROWSER !== '1' && process.platform === 'win32') {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref()
  }
}

function npm(command) {
  const result = spawnSync('npm ' + command, { shell: true, stdio: 'inherit' })
  if (result.status !== 0) throw new Error('npm ' + command + ' failed.')
}

function needsBuild() {
  if (!existsSync('.next/BUILD_ID')) return true
  const built = statSync('.next/BUILD_ID').mtimeMs
  const changed = file => statSync(file).mtimeMs > built
  return ['package.json', 'package-lock.json', 'tsconfig.json', '.env.local'].some(file => existsSync(file) && changed(file)) ||
    ['app', 'lib'].some(dir => readdirSync(dir, { recursive: true }).some(file => changed(dir + '/' + file)))
}

async function start() {
  if (await running()) return openBrowser()
  const next = 'node_modules/next/dist/bin/next'
  const firstRun = !existsSync(next)
  if (firstRun) {
    console.log('Installing LevelReady dependencies. This may take a few minutes.')
    npm('ci')
  }
  if (firstRun || needsBuild()) npm('run build')
  console.log('Keep this window open. Press Ctrl+C to stop LevelReady.')
  const server = spawn(process.execPath, [next, 'start', '--hostname', host, '--port', String(port)], { stdio: 'inherit' })
  server.on('exit', code => { process.exitCode = code ?? 0 })
  try {
    for (let i = 0; i < 80 && server.exitCode === null; i++) {
      await wait(400)
      if (await running()) return openBrowser()
    }
    throw new Error('Could not reach LevelReady at ' + url)
  } catch (error) {
    server.kill()
    throw error
  }
}

start().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
