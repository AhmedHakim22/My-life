import { supabase } from '../lib/supabase';

export interface Person {
  name: string;
  avatar: string;
  /** Days on which they finished a challenge. Worship is left out of both numbers. */
  days: number;
  /** Points since Saturday. */
  week: number;
}

export interface ArenaParticipant {
  userId: string;
  joinedOn: string;
  sharesDetails: boolean;
  /** Chosen, but closed until a friend is in it too. No ticks and no points until then. */
  waiting: boolean;
  completedDays: string[];
  /** Finished tasks of today and yesterday. null when this person keeps them private. */
  recentTasks: Record<string, string[]> | null;
}

/** 1 to 7 days, 8 to 30, and 31 to 90. */
export type Tier = 'SHORT' | 'MEDIUM' | 'LONG';

/** `private`: only you see it. It earns nothing and does not decide whether the day is finished. */
export interface ArenaTask {
  id: string;
  title: string;
  private?: boolean;
}

/** Whose idea a challenge is. */
export interface Credit {
  name: string;
  url: string | null;
}

/** For each length: challenges a person can be in on the same day, and daily tasks a challenge can ask for. */
export type ArenaRules = Record<Tier, { slots: number; tasks: number }>;

export interface ArenaChallenge {
  id: string;
  title: string;
  icon: string;
  createdBy: string | null;
  /** Only published challenges reach everyone. A proposal reaches its author and the owner. */
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  /** An act of worship has no ranking, and people in it see only themselves. */
  isWorship: boolean;
  seriesId: string | null;
  step: number | null;
  /** Three challenges, one of each length, that complete each other. */
  kitId: string | null;
  /** A whole package in one challenge, posted by the owner: more tasks than its length allows, and private things. */
  isRoutine: boolean;
  credit: Credit | null;
  /** Everyone in it. `participants` holds only you when the challenge is worship. */
  peopleCount: number;
  /** Your friends who are in it or waiting in it. Always empty for worship. */
  friendsIn: string[];
  startDate: string;
  durationDays: number;
  tasks: ArenaTask[];
  participants: ArenaParticipant[];
  cheersToday: { from: string; to: string }[];
}

/** A private task for today. Nobody else receives it. */
export interface OwnTask {
  id: string;
  title: string;
  done: boolean;
  /** False when it was written before your first friend came. */
  earns: boolean;
}

export interface ArenaState {
  me: string;
  isOwner: boolean;
  isMember: boolean;
  today: string;
  yesterdayOpen: boolean;
  /** The owner's starting link, for the first people. null for everyone else. */
  entryCode: string | null;
  /** Your own link, and how many friends entered with it. null for visitors. */
  invite: { code: string; used: number; /** null: as many as you like. */ limit: number | null } | null;
  /** What everyone but the owner gets. */
  inviteLimit: number;
  friends: string[];
  /** True from your first friend on, even if that friend leaves. */
  started: boolean;
  points: number;
  ownTasks: OwnTask[];
  rules: ArenaRules;
  /** Series titles by id. */
  series: Record<string, string>;
  /** Kit titles by id. */
  kits: Record<string, string>;
  /** Your finished days in challenges you left or the owner removed. */
  past: { startDate: string; durationDays: number; joinedOn: string; completedDays: string[] }[];
  /** False for people who joined before recovery codes existed. */
  hasRecovery: boolean;
  /** Set when the owner removed you. */
  removed: { reason: string | null; canReturn: boolean } | null;
  people: Record<string, Person>;
  challenges: ArenaChallenge[];
}

/** What an invite link is. null when it does not work. */
export type FriendLink =
  | { kind: 'START' }
  | { kind: 'FRIEND'; name: string; avatar: string; mine: boolean; known: boolean; full: boolean };

export interface ChallengeInput {
  title: string;
  icon: string;
  startDate: string;
  days: number;
  tasks: string[];
  isWorship: boolean;
  /** Owner only, with the three below. */
  isRoutine: boolean;
  privateTasks: string[];
  credit: Credit | null;
}

export interface SeriesInput {
  title: string;
  icon: string;
  startDate: string;
  isWorship: boolean;
  steps: { days: number; tasks: string[] }[];
}

export interface KitInput {
  title: string;
  icon: string;
  startDate: string;
  isWorship: boolean;
  /** One of each length. */
  parts: { days: number; tasks: string[] }[];
}

/** What the owner sees. It holds no email, no private task and no exact visit date. */
export interface AdminState {
  openedToday: number;
  openedThisWeek: number;
  newThisWeek: number;
  days: { day: string; people: number }[];
  /** Percent still going, by challenge id. Missing for worship and for challenges younger than two days. */
  staying: Record<string, number>;
  /** Of the people inside for two days or more: how many had a friend enter with their link in the first two. */
  bringing: { people: number; brought: number };
  people: { id: string; isNew: boolean; invitedBy: string | null; seen: 'TODAY' | 'WEEK' | 'MONTH' | 'AWAY' | 'UNKNOWN'; challenges: number }[];
  removed: (Person & { id: string; reason: string | null; canReturn: boolean })[];
}

export const ERROR_TEXT: Record<string, string> = {
  NOT_ALLOWED: 'مش مسموح بالخطوة دي من حسابك',
  NOT_FOUND: 'التحدي ده اتمسح',
  BAD_CODE: 'اللينك ده قديم أو ناقص. اطلب لينك جديد',
  BAD_RECOVERY: 'الإيميل أو الكود غلط. راجعهم وجرّب تاني',
  TOO_MANY_TRIES: 'محاولات كتير غلط. استنى ربع ساعة وجرّب تاني',
  WRONG_PASSWORD: 'كلمة السر غلط. لو ناسيها، اعمل خروج ورجّع حسابك بكود الاسترجاع الأول',
  OWNER_ACCOUNT: 'حساب صاحب مِرماح مش بيتمسح من هنا',
  EASY_PASSWORD: 'دي سهلة التخمين. اختار كلمة سر تانية',
  BAD_PASSWORD: 'كلمة السر أقل حاجة 6 حروف أو أرقام',
  NO_CONTACT: 'ممنوع رقم تليفون أو لينك أو إيميل هنا. ده لأمان الناس',
  BAD_KIT: 'الطقم لازم يكون جولة وشوط ورحلة',
  ARENA_FULL: 'مِرماح كملت دلوقتي',
  CHALLENGE_FULL: 'التحدي كمل، فيه 300 شخص',
  HAS_PENDING: 'عندك اقتراح مستني موافقة. استنى الرد عليه أو اسحبه',
  ALREADY_REVIEWED: 'الاقتراح ده اتسحب أو اترد عليه خلاص',
  TOO_MANY_OWN_TASKS: 'ليك 3 مهام خاصة بس في اليوم',
  TEXT_REQUIRED: 'فيه خانة فاضية، كمّلها',
  TEXT_TOO_LONG: 'النص طويل، اختصره شوية',
  BAD_START: 'البداية لازم تكون من النهارده لحد 30 يوم قدام',
  BAD_DURATION: 'المدة لازم تكون من يوم لـ90 يوم',
  BAD_TASKS: 'عدد المهام أكتر من المسموح للمدة دي',
  BAD_STEPS: 'السلسلة من محطتين لـ5 محطات',
  BAD_REMINDER: 'التذكير مش شغال على المتصفح ده. جرّب من كروم أو سفاري',
  BAD_RULES: 'الرقم ده بره المسموح',
  TIER_FULL: 'معاك تحدي من النوع ده. خلّصه الأول',
  STEP_LOCKED: 'المحطة دي لسه مقفولة. خلّص اللي قبلها الأول',
  PUBLISHED_FIXED: 'التحدي نزل للناس، فمينفعش تغيّر مدته أو عدد مهامه',
  CHALLENGE_ENDED: 'التحدي ده خلص',
  DAY_CLOSED: 'اليوم ده اتقفل. آخر ميعاد كان الظهر تاني يوم',
  DAY_OUTSIDE_CHALLENGE: 'اليوم ده بره أيام التحدي',
  NOT_PARTICIPANT: 'انضم للتحدي الأول',
  WAITING_FRIEND: 'التحدي هيبدأ أول ما صاحبك يدخله',
  INVITES_USED: 'دعوات اللينك ده كملت. اطلب لينك من صاحب تاني',
  OWN_LINK: 'ده لينكك إنت. ابعته لصاحبك'
};

/** The server was not reached, so trying again later can work. */
export class OfflineError extends Error {}
const NO_CONNECTION = 'مفيش نت دلوقتي. اتصل وجرّب تاني';
/** The connection came back a moment before the session was renewed. Our own refusals use other codes. */
const NOT_SIGNED_IN_YET = ['42501', 'PGRST301', 'PGRST303'];

async function call<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('السحابة مش متظبطة على النسخة دي');
  // Without this, an old session is tried again for half a minute first.
  if (navigator.onLine === false) throw new OfflineError(NO_CONNECTION);
  const { data, error } = await supabase.rpc(fn, args);
  if (!error) return data as T;
  if (error.code === 'PGRST202') throw new Error('مِرماح لسه مش متفعّلة في قاعدة البيانات');
  if (ERROR_TEXT[error.message]) throw new Error(ERROR_TEXT[error.message]);
  console.warn(`${fn} failed:`, error);
  // The database always gives a code. Without one, the request never got there.
  if (!error.code || NOT_SIGNED_IN_YET.includes(error.code)) throw new OfflineError(NO_CONNECTION);
  throw new Error('حصلت مشكلة. جرّب تاني كمان شوية');
}

export const arenaApi = {
  state: () => call<ArenaState>('arena_state'),
  /** These two work before signing in. */
  linkWorks: (code: string) => call<boolean>('arena_code_ok', { p_code: code }),
  /** Sets a new password and returns a new recovery code. */
  recover: async (email: string, code: string, password: string): Promise<string> => {
    const next = await call<string | null>('arena_recover', { p_email: email, p_code: code, p_password: password });
    if (!next) throw new Error(ERROR_TEXT.BAD_RECOVERY);
    return next;
  },
  newRecovery: () => call<string>('arena_new_recovery'),
  /** Deletes the account and everything the server has for it. Nothing brings it back. */
  deleteAccount: async (password: string): Promise<void> => {
    if (!(await call<boolean>('arena_delete_account', { p_password: password }))) throw new Error(ERROR_TEXT.WRONG_PASSWORD);
  },
  /** `hour` is null when this device has no reminder, and `key` until the server can send. */
  reminder: (endpoint: string | null) => call<{ key: string | null; hour: number | null }>('arena_reminder', { p_endpoint: endpoint }),
  reminderOn: (endpoint: string, p256dh: string, auth: string, hour: number) =>
    call('arena_reminder_on', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_hour: hour }),
  reminderOff: (endpoint: string) => call('arena_reminder_off', { p_endpoint: endpoint }),
  /** Enters the arena the first time; afterwards it updates your name and picture. */
  enter: (code: string, name: string, avatar: string) =>
    call('arena_enter', { p_code: code, p_name: name, p_avatar: avatar }),
  /** Remembers that you opened the arena today. */
  seen: () => call('arena_seen'),
  admin: () => call<AdminState>('arena_admin'),
  setRules: (rules: ArenaRules) => call('arena_set_rules', { p_rules: rules }),
  unblock: (userId: string) => call('arena_unblock', { p_user: userId }),
  /** The person reads the reason the next time they open the arena. */
  block: (userId: string, reason: string, canReturn: boolean) =>
    call('arena_block', { p_user: userId, p_reason: reason, p_can_return: canReturn }),
  newCode: () => call('arena_new_code'),
  /** Works before signing in. */
  inviteFrom: (code: string) => call<FriendLink | null>('arena_invite_from', { p_code: code }),
  befriend: (code: string) => call('arena_befriend', { p_code: code }),
  setInviteLimit: (limit: number) => call('arena_set_invites', { p_limit: limit }),
  newInvite: () => call('arena_new_invite'),
  create: (input: ChallengeInput) =>
    call<string>('arena_create', {
      p_title: input.title,
      p_icon: input.icon,
      p_color: 'sun', // The column stays required; each person's look now sets the colours.
      p_start: input.startDate,
      p_days: input.days,
      p_tasks: [...input.tasks, ...input.privateTasks.map(title => ({ title, private: true }))],
      p_share: false,
      p_worship: input.isWorship,
      p_routine: input.isRoutine,
      p_credit_name: input.credit?.name ?? null,
      p_credit_url: input.credit?.url ?? null
    }),
  createSeries: (input: SeriesInput) =>
    call<string>('arena_create_series', {
      p_title: input.title,
      p_icon: input.icon,
      p_start: input.startDate,
      p_worship: input.isWorship,
      p_steps: input.steps
    }),
  createKit: (input: KitInput) =>
    call<string>('arena_create_kit', {
      p_title: input.title,
      p_icon: input.icon,
      p_start: input.startDate,
      p_worship: input.isWorship,
      p_parts: input.parts
    }),
  edit: (challengeId: string, input: ChallengeInput) =>
    call('arena_edit', {
      p_challenge: challengeId,
      p_title: input.title,
      p_icon: input.icon,
      p_start: input.startDate,
      p_days: input.days,
      // In the order they are stored. The server remembers which ones are private.
      p_tasks: [...input.tasks, ...input.privateTasks],
      p_worship: input.isWorship
    }),
  review: (challengeId: string, approve: boolean) =>
    call('arena_review', { p_challenge: challengeId, p_approve: approve }),
  join: (challengeId: string, share: boolean) => call('arena_join', { p_challenge: challengeId, p_share: share }),
  leave: (challengeId: string) => call('arena_leave', { p_challenge: challengeId }),
  remove: (challengeId: string) => call('arena_delete', { p_challenge: challengeId }),
  check: (challengeId: string, day: string, taskId: string, done: boolean) =>
    call('arena_check', { p_challenge: challengeId, p_day: day, p_task: taskId, p_done: done }),
  addOwnTask: (title: string) => call('arena_own_add', { p_title: title }),
  checkOwnTask: (taskId: string, done: boolean) => call('arena_own_check', { p_task: taskId, p_done: done }),
  removeOwnTask: (taskId: string) => call('arena_own_remove', { p_task: taskId }),
  cheer: (challengeId: string, to: string) => call('arena_cheer', { p_challenge: challengeId, p_to: to })
};

/** مِرماح's own address. A local copy keeps its links to itself. */
export const arenaHome = (): string => {
  const { hostname, origin } = window.location;
  if (hostname.endsWith('.vercel.app')) return 'https://mirmah.vercel.app/';
  return origin + (import.meta.env.MODE === 'mermah' ? '/' : '/arena/');
};

/** The details sit after "#", so they are never sent to the web server or saved in its logs. */
export const entryLink = (code: string, challengeId?: string): string =>
  `${arenaHome()}#join=${code}${challengeId ? `&c=${challengeId}` : ''}`;

/** Accepts a whole link or the code alone. */
export function parseEntryLink(text: string): { code: string; challengeId: string | null } {
  const params = new URLSearchParams(text.split('#').pop());
  return {
    code: (params.get('join') ?? (text.includes('=') ? '' : text)).trim().toLowerCase(),
    challengeId: params.get('c')
  };
}
