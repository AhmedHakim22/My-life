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

export interface ArenaChallenge {
  id: string;
  title: string;
  icon: string;
  createdBy: string | null;
  /** Only published challenges reach everyone. A proposal reaches its author and the owner. */
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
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
  BAD_DURATION: 'المدة لازم تكون من 3 لـ90 يوم',
  BAD_TASKS: 'اكتب من مهمة لـ7 مهام',
  CHALLENGE_ENDED: 'التحدي ده خلص',
  DAY_CLOSED: 'اليوم ده اتقفل. التسجيل بيقفل الظهر تاني يوم',
  DAY_OUTSIDE_CHALLENGE: 'اليوم ده بره أيام التحدي',
  NOT_PARTICIPANT: 'انضم للتحدي الأول'
};

async function call<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('السحابة مش متظبطة على النسخة دي');
  const { data, error } = await supabase.rpc(fn, args);
  if (!error) return data as T;
  if (error.code === 'PGRST202') throw new Error('ساحة التحديات لسه مش متفعّلة في قاعدة البيانات');
  if (ERROR_TEXT[error.message]) throw new Error(ERROR_TEXT[error.message]);
  console.warn(`${fn} failed:`, error);
  throw new Error('معرفناش نوصل للسيرفر. شوف النت وجرّب تاني');
}

export const arenaApi = {
  state: () => call<ArenaState>('arena_state'),
  /** Enters the arena the first time; afterwards it updates your name and picture. */
  enter: (code: string, name: string, avatar: string) =>
    call('arena_enter', { p_code: code, p_name: name, p_avatar: avatar }),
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
      p_share: input.share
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
