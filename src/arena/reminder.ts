import { arenaApi } from './api';

export type Reminder =
  /** Nothing to offer: this browser cannot, or the server is not ready. */
  | { kind: 'NONE' }
  /** iPhone and iPad allow notifications only for an app on the home screen. */
  | { kind: 'ADD_TO_HOME' }
  /** The person refused before. Only the phone's settings can change that. */
  | { kind: 'REFUSED' }
  | { kind: 'READY'; key: string; hour: number | null };

export const DEFAULT_HOUR = 20;
/** Morning to 10 at night. The database refuses any other hour. */
export const HOURS = Array.from({ length: 15 }, (_, i) => i + 8);
export const hourName = (hour: number): string => `${hour > 12 ? hour - 12 : hour} ${hour < 12 ? 'ص' : 'م'}`;

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isOnHomeScreen = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const canNotify = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription(): Promise<PushSubscription | null> {
  if (!canNotify()) return null;
  const worker = await navigator.serviceWorker.getRegistration('/');
  return (await worker?.pushManager.getSubscription()) ?? null;
}

const save = (device: PushSubscription, hour: number) => {
  const { p256dh, auth } = device.toJSON().keys!;
  return arenaApi.reminderOn(device.endpoint, p256dh, auth, hour);
};

export async function readReminder(): Promise<Reminder> {
  // Only مِرماح's own site has the worker that shows it.
  if (import.meta.env.MODE !== 'mermah') return { kind: 'NONE' };
  const needsHome = isApple() && !isOnHomeScreen();
  if (!needsHome && !canNotify()) return { kind: 'NONE' };
  const { key, hour } = await arenaApi.reminder((await subscription())?.endpoint ?? null);
  if (!key) return { kind: 'NONE' };
  if (needsHome) return { kind: 'ADD_TO_HOME' };
  return Notification.permission === 'denied' ? { kind: 'REFUSED' } : { kind: 'READY', key, hour };
}

/** Must start from a tap, or the phone does not ask. false when the person did not agree. */
export async function turnOn(key: string, hour: number): Promise<boolean> {
  if ((await Notification.requestPermission()) !== 'granted') return false;
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  // One left from another account on this phone.
  await (await pushManager.getSubscription())?.unsubscribe();
  const device = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await save(device, hour);
  } catch (e) {
    await device.unsubscribe();
    throw e;
  }
  return true;
}

export async function changeHour(hour: number): Promise<void> {
  const device = await subscription();
  if (!device) throw new Error('التذكير وقف على الجهاز ده. شغّله من تاني');
  await save(device, hour);
}

export async function turnOff(): Promise<void> {
  const device = await subscription();
  if (!device) return;
  await arenaApi.reminderOff(device.endpoint);
  await device.unsubscribe();
}

/** For signing out. Without a connection the address stops working here, and the server drops it at its next try. */
export async function forgetReminder(): Promise<void> {
  try {
    const device = await subscription();
    if (!device) return;
    await Promise.race([arenaApi.reminderOff(device.endpoint), new Promise(done => setTimeout(done, 3000))]).catch(() => {});
    await device.unsubscribe();
  } catch (e) {
    console.warn('Reminder not removed from this device:', e);
  }
}
