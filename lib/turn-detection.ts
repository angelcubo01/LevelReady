// Ignore single clicks and leave language learners a generous thinking pause.
// Only recorded dialogues use this detector. Live calls use semantic VAD.
export function turnDetector() {
  let voiced = 0
  let lastVoice = -Infinity
  let floor = 0.003
  let completed = false
  return (level: number, now: number) => {
    if (completed) return false
    const threshold = Math.max(0.012, floor * 3)
    if (level > threshold) {
      if (voiced < 5 && now - lastVoice > 500) voiced = 0
      voiced++
      lastVoice = now
    } else {
      floor = floor * 0.96 + level * 0.04
    }
    if (voiced >= 5 && now - lastVoice >= 1750) {
      completed = true
      return true
    }
    return false
  }
}
