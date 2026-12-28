import { defineConfig, devices } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = 3147
const url = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  use: {
    ...devices['Desktop Chrome'], baseURL: url, viewport: { width: 1440, height: 900 },
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
    permissions: ['microphone'],
  },
  webServer: {
    command: 'npm run start -- --port ' + port,
    url, timeout: 45_000,
    env: { ...process.env, OPENAI_API_KEY: '', B2_DATA_DIR: mkdtempSync(join(tmpdir(), 'b2-browser-test-')) },
  },
})
