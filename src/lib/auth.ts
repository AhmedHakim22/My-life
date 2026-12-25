import { supabase } from './supabase';

/** Holds the owner's user id once this browser has been confirmed as theirs. */
const OWNER_DEVICE_KEY = 'masaar_owner_device';

export type AppAccess = 'OWNER' | 'NOT_OWNER' | 'SIGNED_OUT' | 'UNREACHABLE';

/** Sync needs a live session. The database rejects every request without one. */
export async function hasCloudSession(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data.session);
  } catch {
    return false;
  }
}

const readOwnerDevice = (): string | null => {
  try {
    return localStorage.getItem(OWNER_DEVICE_KEY);
  } catch {
    return null;
  }
};

/**
 * Decides who may open the personal app. Friends have accounts in the same project, so a
 * valid session is not enough. A device already confirmed as the owner's also opens offline.
 */
export async function checkAppAccess(): Promise<AppAccess> {
  if (!supabase) return 'UNREACHABLE';
  const ownerId = readOwnerDevice();
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  if (!data.session) return ownerId && !navigator.onLine ? 'OWNER' : 'SIGNED_OUT';

  const userId = data.session.user.id;
  if (ownerId === userId) return 'OWNER';

  const { data: isOwner, error } = await supabase.rpc('masaar_is_owner');
  // Without the function, the arena is not installed yet and only the owner's account exists.
  if (error && error.code !== 'PGRST202') return 'UNREACHABLE';
  if (!error && isOwner !== true) return 'NOT_OWNER';
  localStorage.setItem(OWNER_DEVICE_KEY, userId);
  return 'OWNER';
}

export function describeAuthError(message: string): string {
  if (message.includes('Invalid login credentials')) return 'الإيميل أو كلمة السر غلط';
  if (message.includes('already registered')) return 'الإيميل ده عنده حساب. اختار "عندي حساب"';
  if (message.includes('Email not confirmed')) return 'الحساب لسه محتاج تأكيد';
  if (message.includes('rate limit')) return 'ناس كتير بتدخل دلوقتي. جرّب بعد 5 دقايق';
  if (message.includes('not authorized')) return 'التسجيل واقف دلوقتي. كلّم صاحب الدعوة';
  if (message.includes('Password should')) return 'كلمة السر ضعيفة. اختار واحدة أطول';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'مفيش نت. اتصل وجرّب تاني';
  console.warn('Sign-in failed:', message);
  return 'ماعرفناش نكمّل دلوقتي. جرّب تاني كمان شوية';
}

export async function signIn(email: string, password: string): Promise<string | null> {
  if (!supabase) return 'السحابة مش متظبطة على النسخة دي';
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return error ? describeAuthError(error.message) : null;
}

/** Signs out on this device only. Local data stays in the browser and is not deleted. */
export async function signOut(): Promise<void> {
  localStorage.removeItem(OWNER_DEVICE_KEY);
  await supabase?.auth.signOut({ scope: 'local' });
}
