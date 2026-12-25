import { supabase } from '../lib/supabase';

export interface Person {
  name: string;
  avatar: string;
}

export interface ArenaParticipant {
  userId: string;
  joinedOn: string;
  sharesDetails: boolean;
  completedDays: string[];
  /** Finished tasks of today and yesterday. null when this person keeps them private. */
  recentTasks: Record<string, string[]> | null;
}

/** 1 to 7 days, 8 to 30, and 31 to 90. */
export type Tier = 'SHORT' | 'MEDIUM' | 'LONG';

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
  /** Everyone in it. `participants` holds only you when the challenge is worship. */
  peopleCount: number;
  startDate: string;
  durationDays: number;
  tasks: { id: string; title: string }[];
  participants: ArenaParticipant[];
  cheersToday: { from: string; to: string }[];
}

/** A private task for today. Nobody else receives it. */
export interface OwnTask {
  id: string;
  title: string;
  done: boolean;
}

export interface ArenaState {
  me: string;
  isOwner: boolean;
  isMember: boolean;
  today: string;
  yesterdayOpen: boolean;
  entryCode: string | null;
  points: number;
  ownTasks: OwnTask[];
  rules: ArenaRules;
  /** Series titles by id. */
  series: Record<string, string>;
  people: Record<string, Person>;
  challenges: ArenaChallenge[];
}

export interface ChallengeInput {
  title: string;
  icon: string;
  startDate: string;
  days: number;
  tasks: string[];
  share: boolean;
  isWorship: boolean;
}

export interface SeriesInput {
  title: string;
  icon: string;
  startDate: string;
  isWorship: boolean;
  steps: { days: number; tasks: string[] }[];
}

/** What the owner sees. It holds no email, no private task and no exact visit date. */
export interface AdminState {
  openedToday: number;
  openedThisWeek: number;
  newThisWeek: number;
  days: { day: string; people: number }[];
  /** Percent still going, by challenge id. Missing for worship and for challenges younger than two days. */
  staying: Record<string, number>;
  people: { id: string; isNew: boolean; seen: 'TODAY' | 'WEEK' | 'MONTH' | 'AWAY' | 'UNKNOWN'; challenges: number }[];
  removed: (Person & { id: string })[];
}

const ERROR_TEXT: Record<string, string> = {
  NOT_ALLOWED: 'مش مسموح بالخطوة دي من حسابك',
  NOT_FOUND: 'التحدي ده اتمسح',
  BAD_CODE: 'لينك الدخول قديم أو ناقص. اطلب لينك جديد',
  ARENA_FULL: 'الساحة كملت',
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
  BAD_RULES: 'الأرقام لازم تكون من 1 لـ5',
  TIER_FULL: 'مكانك في المدة دي مشغول. خلّص اللي معاك الأول',
  STEP_LOCKED: 'المحطة دي لسه مقفولة. خلّص اللي قبلها، أو استنى يوم بدايتها',
  PUBLISHED_FIXED: 'التحدي نزل للناس، فمدته وعدد مهامه ثابتين',
  CHALLENGE_ENDED: 'التحدي ده خلص',
  DAY_CLOSED: 'اليوم ده اتقفل. التسجيل بيقفل الظهر تاني يوم',
  DAY_OUTSIDE_CHALLENGE: 'اليوم ده بره أيام التحدي',
  NOT_PARTICIPANT: 'انضم للتحدي الأول'
};

async function call<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('السحابة مش متظبطة على النسخة دي');
  const { data, error } = await supabase.rpc(fn, args);
  if (!error) return data as T;
  if (error.code === 'PGRST202') throw new Error('مِرماح لسه مش متفعّلة في قاعدة البيانات');
  if (ERROR_TEXT[error.message]) throw new Error(ERROR_TEXT[error.message]);
  console.warn(`${fn} failed:`, error);
  throw new Error('معرفناش نوصل للسيرفر. شوف النت وجرّب تاني');
}

export const arenaApi = {
  state: () => call<ArenaState>('arena_state'),
  /** Enters the arena the first time; afterwards it updates your name and picture. */
  enter: (code: string, name: string, avatar: string) =>
    call('arena_enter', { p_code: code, p_name: name, p_avatar: avatar }),
  /** Remembers that you opened the arena today. */
  seen: () => call('arena_seen'),
  admin: () => call<AdminState>('arena_admin'),
  setRules: (rules: ArenaRules) => call('arena_set_rules', { p_rules: rules }),
  unblock: (userId: string) => call('arena_unblock', { p_user: userId }),
  block: (userId: string) => call('arena_block', { p_user: userId }),
  newCode: () => call('arena_new_code'),
  create: (input: ChallengeInput) =>
    call<string>('arena_create', {
      p_title: input.title,
      p_icon: input.icon,
      p_color: 'sun', // The column stays required; each person's look now sets the colours.
      p_start: input.startDate,
      p_days: input.days,
      p_tasks: input.tasks,
      p_share: input.share,
      p_worship: input.isWorship
    }),
  createSeries: (input: SeriesInput) =>
    call<string>('arena_create_series', {
      p_title: input.title,
      p_icon: input.icon,
      p_start: input.startDate,
      p_worship: input.isWorship,
      p_steps: input.steps
    }),
  edit: (challengeId: string, input: ChallengeInput) =>
    call('arena_edit', {
      p_challenge: challengeId,
      p_title: input.title,
      p_icon: input.icon,
      p_start: input.startDate,
      p_days: input.days,
      p_tasks: input.tasks,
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

/** The details sit after "#", so they are never sent to the web server or saved in its logs. */
export const entryLink = (code: string, challengeId?: string): string =>
  `${window.location.origin}/arena/#join=${code}${challengeId ? `&c=${challengeId}` : ''}`;

/** Accepts a whole link or the code alone. */
export function parseEntryLink(text: string): { code: string; challengeId: string | null } {
  const params = new URLSearchParams(text.split('#').pop());
  return {
    code: (params.get('join') ?? (text.includes('=') ? '' : text)).trim().toLowerCase(),
    challengeId: params.get('c')
  };
}
