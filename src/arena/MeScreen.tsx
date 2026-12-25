import React, { useState } from 'react';
import { Check, ChevronLeft, KeyRound, Layers, Lock, Milestone, RotateCcw, Settings2, Share2, Trophy, Zap } from 'lucide-react';
import { arenaApi } from './api';
import { FRAMES, frameOf } from './frames';
import { badgesOf, myRecord, type BadgeId, type BadgeState } from './badges';
import { challengePhase } from './compliance';
import { DeleteAccount, type OnDeleted } from './DeleteAccount';
import { InviteCard } from './Friends';
import { LOOKS, setLook, useLook } from './look';
import { PrivacyLink } from './Privacy';
import { RecoveryCode } from './RecoveryCode';
import { ReminderCard } from './ReminderCard';
import { Runner } from './Runner';
import { myWeek } from './TodayScreen';
import { shortName } from './names';
import { count, countDays, NAME_STORY, ProfileFields, type ArenaContext } from './ui';

const BADGE_ICONS: Record<BadgeId, React.ReactNode> = {
  FIRST_DAY: <Check className="w-7 h-7 stroke-[3]" />,
  SEVEN_IN_A_ROW: <Zap className="w-7 h-7" />,
  CAME_BACK: <RotateCcw className="w-7 h-7" />,
  THIRTY_DAYS: <Trophy className="w-7 h-7" />,
  FULL_DAY: <Layers className="w-7 h-7" />,
  STATION_1: <Milestone className="w-7 h-7" />,
  STATION_2: <Milestone className="w-7 h-7" />,
  STATION_3: <Milestone className="w-7 h-7" />
};

const Badge: React.FC<BadgeState> = ({ id, label, earned, progress }) => (
  <li className="flex flex-col items-center gap-2 text-center" aria-label={`${label}: ${earned ? 'معاك' : progress ? `${progress.done} من ${progress.of}` : 'لسه'}`}>
    <span className="relative w-16 h-16 grid place-items-center" aria-hidden="true">
      <svg viewBox="0 0 64 64" className="absolute inset-0" fill="none">
        <path
          d="M32 4l24 14v28L32 60 8 46V18z"
          {...(earned ? { fill: 'var(--accent)' } : { stroke: 'var(--miss)', strokeWidth: 2.5, strokeDasharray: '5 5' })}
        />
      </svg>
      <span className={`relative ${earned ? 'text-[var(--on)]' : 'text-[var(--miss)]'}`}>{BADGE_ICONS[id]}</span>
    </span>
    <span className={`text-[13px] leading-snug ${earned ? '' : 'text-[var(--muted)]'}`}>
      {label}
      {!earned && progress && <span className="block">{progress.done} من {progress.of}</span>}
    </span>
  </li>
);

const EditProfile: React.FC<ArenaContext & { onDone: () => void }> = ({ state, busy, run, onDone }) => {
  const mine = state.people[state.me];
  const [name, setName] = useState(mine.name);
  const [avatar, setAvatar] = useState(mine.avatar);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        void run(() => arenaApi.enter('', name, avatar)).then(saved => saved && onDone());
      }}
      className="arena-panel space-y-5"
    >
      <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
      <div className="grid grid-cols-2 gap-2">
        <button type="submit" disabled={busy} className="arena-btn arena-btn-main">احفظ</button>
        <button type="button" onClick={onDone} className="arena-btn arena-btn-line">إلغاء</button>
      </div>
    </form>
  );
};

/** The frame you have, how far the next one is, and the whole way up when opened. */
const FrameCard: React.FC<{ avatar: string; days: number }> = ({ avatar, days }) => {
  const { frame, next } = frameOf(days);
  return (
    <section className="arena-panel space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-bold">إطارك {frame.name}</h2>
        {next && <span className="text-sm text-[var(--muted)]">الجاي {next.name}</span>}
      </div>
      {next && (
        <span className="block h-2 rounded-full overflow-hidden bg-[var(--line)]" aria-hidden="true">
          <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${(100 * (days - frame.days)) / (next.days - frame.days)}%` }} />
        </span>
      )}
      <p className="text-[15px]">{next ? `فاضلك ${countDays(next.days - days)}، تخلّص في كل يوم منهم تحدي.` : 'وصلت لأعلى إطار في مِرماح. ما شاء الله!'}</p>
      <details>
        <summary className="min-h-[44px] flex items-center text-sm font-semibold underline underline-offset-4 cursor-pointer">شوف كل الإطارات</summary>
        <ul className="mt-2 grid grid-cols-4 gap-x-2 gap-y-4 text-center">
          {FRAMES.map(f => (
            <li key={f.id} className="flex flex-col items-center gap-2">
              <Runner avatar={avatar} days={f.days} size={56} />
              <span className="text-[13px] leading-snug">
                <b className="block">{f.name}</b>
                <span className="text-[var(--muted)]">{f.days === 0 ? 'البداية' : countDays(f.days)}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-[var(--muted)]">الإطار عمره ما بيرجع لورا. وأيام تحديات العبادة مش بتتحسب فيه، عشان الناس بتشوفه.</p>
      </details>
    </section>
  );
};

export const MeScreen: React.FC<ArenaContext & { onShareWeek: (days: number) => void; onInvite: () => void; onVault?: () => void; onAdmin: () => void; onSignOut?: () => void; onDeleted?: OnDeleted }> = ({ onShareWeek, onInvite, onVault, onAdmin, onSignOut, onDeleted, ...context }) => {
  const { state, busy, run } = context;
  const [newCode, setNewCode] = useState<string | null>(null);
  const look = useLook();
  const [editing, setEditing] = useState(false);
  const me = state.people[state.me];

  const joined = state.challenges.filter(c => c.status === 'APPROVED' && c.participants.some(p => p.userId === state.me && !p.waiting));
  const ended = joined.filter(c => challengePhase(c, state) === 'ENDED').length;
  const running = joined.length - ended;
  const { longest } = myRecord(state);
  const week = myWeek(state);
  const makeCode = () => {
    if (state.hasRecovery && !window.confirm('تعمل كود جديد؟ الكود القديم هيقف.')) return;
    let code = '';
    void run(async () => {
      code = await arenaApi.newRecovery();
    }).then(made => made && setNewCode(code));
  };
  const waiting = state.challenges.filter(c => c.status === 'PENDING').length;

  if (newCode) return <RecoveryCode code={newCode} onDone={() => setNewCode(null)} />;
  return (
    <>
      <header className="flex flex-col items-center text-center">
        <Runner avatar={me.avatar} days={me.days} size={132} ring={week} />
        <h1 className="arena-title mt-3 text-[26px] max-w-full break-words">{shortName(me.name)}</h1>
        <p className="text-[15px] text-[var(--muted)]">{running === 0 ? 'لسه مادخلتش تحدي' : `في ${count(running, 'تحدي واحد', 'تحديين', 'تحديات', 'تحدي')} دلوقتي`}</p>
        <button type="button" onClick={() => setEditing(!editing)} aria-expanded={editing} className="min-h-[44px] px-3 text-[15px] font-semibold underline underline-offset-4 cursor-pointer">
          غيّر اسمك أو شخصيتك
        </button>
      </header>
      {editing && <EditProfile {...context} onDone={() => setEditing(false)} />}

      {state.isOwner && (
        <button type="button" onClick={onAdmin} className="arena-btn arena-btn-line w-full !min-h-[64px] !justify-between text-start">
          <Settings2 className="w-6 h-6 text-[var(--accent)]" aria-hidden="true" />
          <span className="flex-1">إدارة مِرماح</span>
          {waiting > 0 && <span className="min-w-7 h-7 px-2 rounded-full bg-[var(--accent)] text-[var(--on)] text-sm grid place-items-center" aria-label={`${waiting} مستنيين موافقتك`}>{waiting}</span>}
          <ChevronLeft className="w-5 h-5 text-[var(--muted)]" aria-hidden="true" />
        </button>
      )}

      <dl className="arena-panel !px-0 grid grid-cols-3 text-center">
        {[[state.points, 'نقطة'], [longest, 'أطول فترة بالأيام'], [ended, ended === 1 ? 'تحدي خلص' : 'تحديات خلصت']].map(([value, label], i) => (
          <div key={label} className={`flex flex-col-reverse justify-end px-1 ${i ? 'border-s border-[var(--line)]' : ''}`}>
            <dt className="text-[13px] text-[var(--muted)]">{label}</dt>
            <dd className="arena-title text-2xl">{value}</dd>
          </div>
        ))}
      </dl>

      <FrameCard avatar={me.avatar} days={me.days} />

      {onVault && (
        <button type="button" onClick={onVault} className="arena-btn arena-btn-line w-full !min-h-[68px] !justify-between text-start">
          <Lock className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="flex-1">
            <span className="block">الخزنة السرية</span>
            <span className="block text-sm font-medium text-[var(--muted)]">كلام ليك إنت بس، برقم سري</span>
          </span>
          <ChevronLeft className="w-5 h-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        </button>
      )}

      <ReminderCard user={state.me} />

      <InviteCard {...context} onInvite={onInvite} />

      <section className="space-y-3.5">
        <h2 className="font-bold">شاراتك</h2>
        <ul className="grid grid-cols-4 gap-2">
          {badgesOf(state).map(badge => <Badge key={badge.id} {...badge} />)}
        </ul>
      </section>

      <section>
        <h2 className="mb-3.5 font-bold">اختار لونك</h2>
        <div className="grid grid-cols-4 gap-2">
          {LOOKS.map(({ id, name, ground, accent }) => (
            <button
              key={id}
              type="button"
              aria-pressed={look === id}
              onClick={() => setLook(id)}
              className={`min-h-[88px] rounded-[20px] bg-[var(--panel)] border-2 flex flex-col items-center justify-center gap-2 text-sm font-semibold cursor-pointer ${look === id ? 'border-[var(--accent)]' : 'border-transparent'}`}
            >
              <span className="w-10 h-10 rounded-full border-[9px] outline outline-[1.5px] outline-[var(--line)]" style={{ borderColor: ground, background: accent }} />
              {name}
            </button>
          ))}
        </div>
      </section>

      <button type="button" onClick={() => onShareWeek(week.filter(d => d === 'd').length)} className="arena-btn arena-btn-main w-full">
        <Share2 className="w-5 h-5" />
        <span>شارك أسبوعك</span>
      </button>
      {!state.isOwner && (
        <button type="button" disabled={busy} onClick={makeCode} className="arena-btn arena-btn-line w-full">
          <KeyRound className="w-5 h-5" aria-hidden="true" />
          <span>{state.hasRecovery ? 'اعمل كود استرجاع جديد' : 'اعمل كود استرجاع لحسابك'}</span>
        </button>
      )}
      <details className="arena-panel">
        <summary className="min-h-[28px] font-bold cursor-pointer">يعني إيه مِرماح؟</summary>
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--muted)]">{NAME_STORY}</p>
      </details>
      <PrivacyLink />
      {onSignOut && (
        <button type="button" onClick={onSignOut} className="mx-auto block min-h-[44px] px-4 text-[15px] font-semibold text-[var(--muted)] cursor-pointer">
          خروج
        </button>
      )}
      {onDeleted && !state.isOwner && <DeleteAccount user={state.me} onDeleted={onDeleted} />}
    </>
  );
};
