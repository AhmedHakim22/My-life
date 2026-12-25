import { useSyncExternalStore } from 'react';

export const LOOKS = [
  { id: 'lime', name: 'ليل', ground: '#0D0F0C', accent: '#C4F135' },
  { id: 'rose', name: 'ورد', ground: '#FDF0F5', accent: '#C4286F' },
  { id: 'sky', name: 'سما', ground: '#0B1020', accent: '#7CC4FF' },
  { id: 'sun', name: 'شمس', ground: '#15100A', accent: '#FFC04A' }
] as const;
export type Look = (typeof LOOKS)[number]['id'];

const KEY = 'arena-look';
const listeners = new Set<() => void>();
let current: Look = read();

function read(): Look {
  try {
    const saved = localStorage.getItem(KEY);
    return LOOKS.find(l => l.id === saved)?.id ?? 'lime';
  } catch {
    return 'lime';
  }
}

/** Kept on this device only; nobody else sees which look a person picked. */
export function setLook(look: Look): void {
  current = look;
  try {
    localStorage.setItem(KEY, look);
  } catch {
    // Storage is blocked: the look still changes until the page closes.
  }
  listeners.forEach(notify => notify());
}

export const useLook = (): Look =>
  useSyncExternalStore(
    notify => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => current
  );
