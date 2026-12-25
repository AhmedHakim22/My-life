import React, { useState } from 'react';
import { Check, ChevronLeft, KeyRound, Layers, Lock, Milestone, RotateCcw, Settings2, Share2, Trophy, Zap } from 'lucide-react';
import { arenaApi } from './api';
import { challengePhase, measure } from './compliance';
import { InviteCard } from './Friends';
import { LOOKS, setLook, useLook } from './look';
import { RecoveryCode } from './RecoveryCode';
import { Runner } from './Runner';
import { isFullDay, stationsOf } from './tiers';
import { myWeek } from './TodayScreen';
import { shortName } from './names';
import { count, NAME_STORY, ProfileFields, type ArenaContext } from './ui';

const Badge: React.FC<{ label: string; earned: boolean; icon: React.ReactNode }> = ({ label, earned, icon }) => (
  <li className="flex flex-col items-center gap-2 text-center" aria-label={`${label}: ${earned ? 'معاك' : 'لسه'}`}>
    <span className="relative w-16 h-16 grid place-items-center" aria-hidden="true">
      <svg viewBox="0 0 64 64" className="absolute inset-0" fill="none">
        <path
          d="M32 4l24 14v28L32 60 8 46V18z"
          {...(earned ? { fill: 'var(--accent)' } : { stroke: 'var(--miss)', strokeWidth: 2.5, strokeDasharray: '5 5' })}
        />
      </svg>
      <span className={`relative ${earned ? 'text-[var(--on)]' : 'text-[var(--miss)]'}`}>{icon}</span>
    </span>
    <span className={`text-[13px] leading-snug ${earned ? '' : 'text-[var(--muted)]'}`}>{label}</span>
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

export const MeScreen: React.FC<ArenaContext & { onShareWeek: (days: number) => void; onInvite: () => void; onVault?: () => void; onAdmin: () => void; onSignOut?: () => void }> = ({ onShareWeek, onInvite, onVault, onAdmin, onSignOut, ...context }) => {
  const { state, busy, run } = context;
  const [newCode, setNewCode] = useState<string | null>(null);
  const look = useLook();
  const [editing, setEditing] = useState(false);
  const me = state.people[state.me];

  const joined = state.challenges
    .filter(c => c.status === 'APPROVED')
    .flatMap(challenge => {
      const participant = challenge.participants.find(p => p.userId === state.me);
      return participant && !participant.waiting ? [{ challenge, participant, all: measure(challenge, participant, state, 'ALL') }] : [];
    });
  const ended = joined.filter(j => challengePhase(j.challenge, state) === 'ENDED').length;
  const running = joined.length - ended;
  const longest = Math.max(0, ...joined.map(j => j.all.longest));
  const days = [...new Set(joined.flatMap(j => j.participant.completedDays))];
  const finishedDays = days.length;
  const stations = joined.flatMap(j => stationsOf(j.challenge, j.participant.completedDays, state)).filter(s => s.state === 'DONE').length;
  const cameBack = joined.some(j => /[rm]f*d/.test(j.all.ring.join('')));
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
        <Runner avatar={me.avatar} size={132} ring={week} />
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

      <InviteCard {...context} onInvite={onInvite} />

      <section className="space-y-3.5">
        <h2 className="font-bold">شاراتك</h2>
        <ul className="grid grid-cols-4 gap-2">
          <Badge label="أول يوم" earned={finishedDays >= 1} icon={<Check className="w-7 h-7 stroke-[3]" />} />
          <Badge label="7 أيام ورا بعض" earned={longest >= 7} icon={<Zap className="w-7 h-7" />} />
          <Badge label="رجعت بعد يوم فات" earned={cameBack} icon={<RotateCcw className="w-7 h-7" />} />
          <Badge label="30 يوم مخلّصين" earned={finishedDays >= 30} icon={<Trophy className="w-7 h-7" />} />
          <Badge label="جولة وشوط ورحلة في يوم" earned={days.some(d => isFullDay(d, state))} icon={<Layers className="w-7 h-7" />} />
          {[1, 2, 3].map(n => (
            <Badge key={n} label={['أول محطة', 'تاني محطة', 'تالت محطة'][n - 1]} earned={stations >= n} icon={<Milestone className="w-7 h-7" />} />
          ))}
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
      {onSignOut && (
        <button type="button" onClick={onSignOut} className="mx-auto block min-h-[44px] px-4 text-[15px] font-semibold text-[var(--muted)] cursor-pointer">
          خروج
        </button>
      )}
    </>
  );
};
