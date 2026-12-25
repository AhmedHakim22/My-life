/** Frames around a character, by how many days a person finished a challenge. Nothing takes a frame back. */
export const FRAMES = [
  { id: 'plain', name: 'عادي', days: 0 },
  { id: 'bronze', name: 'برونزي', days: 7 },
  { id: 'silver', name: 'فضي', days: 21 },
  { id: 'gold', name: 'ذهبي', days: 45 },
  { id: 'platinum', name: 'بلاتيني', days: 75 },
  { id: 'diamond', name: 'دايموند', days: 120 },
  { id: 'legend', name: 'أسطوري', days: 180 }
] as const;

export type Frame = (typeof FRAMES)[number];

/** The frame a person has now, and the next one if there is any. */
export function frameOf(days: number): { frame: Frame; next: Frame | null } {
  const at = FRAMES.filter(f => days >= f.days).length - 1;
  return { frame: FRAMES[Math.max(0, at)], next: FRAMES[at + 1] ?? null };
}
