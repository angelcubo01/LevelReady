import { test, expect } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'

test('administrators manage accounts and a teacher previews and assigns work to a student', async ({ browser }) => {
  test.setTimeout(90000)
  const directory = mkdtempSync(join(tmpdir(), 'levelready-roles-'))
  const env = { ...process.env, B2_DATA_DIR: directory, OPENAI_API_KEY: '' }
  const password = 'Test accounts only 2026'
  execFileSync(process.execPath, ['--import', 'tsx', 'tests/workspace-fixture.ts', password], { env, windowsHide: true })

  const baseURL = 'http://127.0.0.1:3148'
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3148'],
    { env, windowsHide: true, stdio: 'inherit' })
  const errors: string[] = []
  try {
    await expect.poll(() => fetch(baseURL).then(response => response.status).catch(() => 0), { timeout: 15000 }).toBe(200)
    for (const role of ['root', 'academy_admin', 'teacher', 'student']) {
      const page = await browser.newPage({ baseURL, viewport: { width: 1366, height: 800 } })
      page.on('pageerror', error => errors.push(error.message))
      await page.goto('/')
      await page.locator('input[name=email]').fill(role + '@example.test')
      await page.locator('input[name=password]').fill(password)
      await page.locator('.auth-submit').click()
      await expect(page.locator('.sidebar')).toBeVisible()
      const navigate = (label: string) => page.locator('.sidebar').getByRole('button', { name: label, exact: true }).click()
      if (role === 'root') {
        await page.getByRole('button', { name: /IA desactivada/ }).click()
        await expect(page.getByRole('dialog')).toContainText('Sin clave de API asignada')
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: 'Gestionar' }).click()
        await page.getByRole('dialog').getByRole('button', { name: 'Presupuesto' }).click()
        await expect(page.getByRole('dialog')).toContainText('Gasto registrado')
      }
      if (role === 'academy_admin') {
        await navigate('Usuarios')
        await page.getByRole('searchbox').fill('student@')
        await page.getByRole('button', { name: 'Gestionar' }).click()
        await expect(page.getByRole('dialog')).toContainText('Editar cuenta')
      }
      if (role === 'teacher') {
        await navigate('Biblioteca')
        await page.getByRole('searchbox').fill('#1')
        await page.getByRole('button', { name: 'Vista previa' }).click()
        await expect(page.locator('.preview-unit')).toHaveCount(17)
        await page.getByRole('dialog').getByRole('button', { name: 'Asignar' }).click()
        await page.getByRole('button', { name: 'Siguiente' }).click()
        await expect(page.getByRole('dialog')).toContainText('B2 Evening')
        await page.getByRole('button', { name: 'Siguiente' }).click()
        await page.locator('input[name=title]').fill('Mock exam December')
        await page.getByRole('button', { name: 'Confirmar tarea' }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page.locator('.assigned-count')).toContainText('1')
      }
      if (role === 'student') {
        await navigate('Mis tareas')
        await expect(page.getByText('Mock exam December')).toBeVisible()
      }
      for (const width of [768, 390, 360]) {
        await page.setViewportSize({ width, height: 800 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth), role).toBeLessThanOrEqual(width)
        expect(await page.locator('.demo-table-scroll, dialog[open]').evaluateAll(nodes =>
          nodes.every(node => node.scrollWidth <= node.clientWidth + 1)), role).toBe(true)
      }
      await page.close()
    }
    expect(errors).toEqual([])
  } finally {
    const exited = once(server, 'exit')
    server.kill()
    if (server.exitCode === null) await exited
    rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})
