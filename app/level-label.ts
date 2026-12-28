// Human names for the exam levels, shared by the admin and student screens.
const names = { b1: 'B1 Preliminary', b2: 'B2 First', c1: 'C1 Advanced' } as const

export function levelLabel(level: string | null | undefined) {
  return names[(level ?? 'b2') as keyof typeof names] ?? names.b2
}
