import { Buffer } from 'node:buffer'

export function wave(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(pcm.length + 36, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

export function readWave(file: Buffer) {
  let offset = 12
  let sampleRate = 0
  while (offset + 8 < file.length) {
    const chunk = file.toString('ascii', offset, offset + 4)
    const length = file.readUInt32LE(offset + 4)
    if (chunk === 'fmt ') sampleRate = file.readUInt32LE(offset + 12)
    if (chunk === 'data' && sampleRate) return { pcm: file.subarray(offset + 8, offset + 8 + length), sampleRate }
    offset += 8 + length + (length % 2)
  }
  throw new Error('Incomplete WAV audio')
}

export function joinSpeech(lines: Buffer[], sampleRate: number, pause = 0.22) {
  const gap = Buffer.alloc(Math.round(sampleRate * pause) * 2)
  let length = 0
  const segments = lines.map((pcm, index) => {
    const start = length / (sampleRate * 2)
    length += pcm.length + (index === lines.length - 1 ? 0 : gap.length)
    return Number(start.toFixed(2))
  })
  const pcm = Buffer.concat(lines.flatMap((line, index) => index === lines.length - 1 ? [line] : [line, gap]))
  return { file: wave(pcm, sampleRate), duration: pcm.length / (sampleRate * 2), segments }
}

// Keep short breathing room without stacking long synthetic silences between speakers.
export function trimSpeech(pcm: Buffer, sampleRate: number) {
  let first = 0, last = pcm.length - 2
  while (first < last && Math.abs(pcm.readInt16LE(first)) < 110) first += 2
  while (last > first && Math.abs(pcm.readInt16LE(last)) < 110) last -= 2
  if (last <= first) return pcm
  const head = Math.round(sampleRate * .075) * 2
  const tail = Math.round(sampleRate * .15) * 2
  return pcm.subarray(Math.max(0, first - head), Math.min(pcm.length, last + 2 + tail))
}
