import { spawnSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const openAIKeyPattern = /^sk-[A-Za-z0-9_-]{16,512}$/

export function windowsProtection(value: string, decrypt = false) {
  const command = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; " +
    '$inputText=[Console]::In.ReadToEnd(); $scope=[Security.Cryptography.DataProtectionScope]::CurrentUser; ' +
    (decrypt
      ? '[Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($inputText),$null,$scope)))'
      : '[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($inputText),$null,$scope)))')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    input: value, encoding: 'utf8', windowsHide: true, timeout: 10000,
  })
  if (result.status !== 0 || !result.stdout) throw new Error('Windows could not access the protected API credential.')
  return result.stdout.trim()
}

function masterKey() {
  const value = process.env.B2_CREDENTIAL_MASTER_KEY ?? ''
  if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new Error('B2_CREDENTIAL_MASTER_KEY must contain 32 random bytes encoded as hex.')
  return Buffer.from(value, 'hex')
}

export function sealCredential(secret: string, id: string) {
  if (process.platform === 'win32') return Buffer.from('dpapi:' + windowsProtection(secret))
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', masterKey(), nonce)
  cipher.setAAD(Buffer.from(id))
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return Buffer.from('aesgcm:' + Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64'))
}

export function openCredential(payload: Uint8Array, id: string) {
  const value = Buffer.from(payload).toString('utf8')
  if (value.startsWith('dpapi:') && process.platform === 'win32') return windowsProtection(value.slice(6), true)
  if (!value.startsWith('aesgcm:')) throw new Error('Unsupported credential storage format.')
  const bytes = Buffer.from(value.slice(7), 'base64')
  const decipher = createDecipheriv('aes-256-gcm', masterKey(), bytes.subarray(0, 12))
  decipher.setAAD(Buffer.from(id))
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}
