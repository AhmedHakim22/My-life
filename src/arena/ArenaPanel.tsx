import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Flag, ListChecks, Loader2, Trophy, UserRound } from 'lucide-react';
import { arenaApi, entryLink, parseEntryLink, type ArenaState } from './api';
import { ChallengeForm } from './ChallengeForm';
import { ChallengeScreen } from './ChallengeScreen';
import { ChallengesScreen } from './ChallengesScreen';
import { challengePhase } from './compliance';
import { useLook } from './look';
import { MeScreen } from './MeScreen';
import { RankingScreen } from './RankingScreen';
import { randomAvatar } from './Runner';
import { TodayScreen } from './TodayScreen';
import { countDays, Field, ProfileFields, type ArenaContext, type RunAction } from './ui';
import './arena.css';

const REFRESH_MS = 180000;

/** Loads the arena and keeps it fresh while the page is visible. */
function useArena() {
  const [state, setState] = useState<ArenaState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const confirmed = useRef<ArenaState | null>(null);
  const waiting = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const refresh = useCallback(async (quiet: boolean) => {
    const request = ++latest.current;
    try {
      const next = await arenaApi.state();
      // A slow older answer must not replace a newer one, or a tick that is still being saved.
      if (request !== latest.current || waiting.current > 0) return;
      confirmed.current = next;
      setState(next);
      if (!quiet) setError(null);
    } catch (e) {
      if (!quiet && request === latest.current) setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh(false);
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true);
    };
    const timer = window.setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      latest.current++;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [refresh]);

  const run = useCallback<RunAction>(
    async (action, preview) => {
      setError(null);
      if (preview) setState(s => s && preview(s));
      else setBusy(true);
      waiting.current++;
      // One at a time and in order, so quick taps on the same task end the way they were tapped.
      const result = queue.current.then(action);
      queue.current = result.catch(() => undefined);
      let problem: string | null = null;
      try {
        await result;
      } catch (e) {
        problem = (e as Error).message;
      }
      waiting.current--;
      if (waiting.current === 0) {
        if (problem) setState(confirmed.current);
        await refresh(problem !== null);
      }
      if (problem) setError(problem);
      if (!preview) setBusy(false);
      return problem === null;
    },
    [refresh]
  );

  return { state, error, busy, run, retry: () => refresh(false) };
}

const EnterForm: React.FC<ArenaContext & { initialCode: string }> = ({ state, busy, run, initialCode }) => {
  const [link, setLink] = useState(initialCode);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(randomAvatar);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        void run(() => arenaApi.enter(parseEntryLink(link).code, name, avatar));
      }}
      className="arena-panel space-y-5"
    >
      <h2 className="arena-title text-2xl">فاضل اسمك ورمزك</h2>
      {!state.isOwner && (
        <Field label="لينك الدخول">
          <input required dir="ltr" value={link} onChange={e => setLink(e.target.value)} className="arena-input" />
        </Field>
      )}
      <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">ادخل الساحة</button>
    </form>
  );
};

const TABS = [
  { id: 'TODAY', label: 'النهارده', icon: ListChecks },
  { id: 'CHALLENGES', label: 'التحديات', icon: Flag },
  { id: 'RANKING', label: 'الترتيب', icon: Trophy },
  { id: 'ME', label: 'أنا', icon: UserRound }
] as const;
type Tab = (typeof TABS)[number]['id'];
type View = { name: Tab } | { name: 'CREATE' } | { name: 'CHALLENGE'; id: string };

/**
 * The whole challenge arena. On the friends' page it fills the screen (`fullPage`);
 * inside MASAAR it is a card with its own menu on top.
 */
export const ArenaPanel: React.FC<{
  entryCode?: string;
  openChallengeId?: string | null;
  fullPage?: boolean;
  onSignOut?: () => void;
}> = ({ entryCode = '', openChallengeId = null, fullPage = false, onSignOut }) => {
  const { state, error, busy, run, retry } = useArena();
  const [view, setView] = useState<View>(openChallengeId ? { name: 'CHALLENGE', id: openChallengeId } : { name: 'TODAY' });
  const [rankedId, setRankedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const look = useLook();
  const top = useRef<HTMLDivElement>(null);

  const go = (next: View) => {
    setNotice(null);
    setView(next);
    if (fullPage) window.scrollTo(0, 0);
    else top.current?.scrollIntoView({ block: 'start' });
  };

  const share = async (text: string, challengeId?: string) => {
    if (!state?.entryCode) return;
    const url = entryLink(state.entryCode, challengeId);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'ساحة التحديات', text, url });
      } else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        setNotice('الكلام واللينك اتنسخوا، ابعتهم لأي حد.');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setNotice(url);
    }
  };

  let content: React.ReactNode;
  if (!state) {
    content = error ? (
      <button type="button" onClick={() => void retry()} className="arena-btn arena-btn-main w-full">جرّب تاني</button>
    ) : (
      <div className="py-16 flex justify-center" role="status" aria-label="جاري التحميل">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  } else if (!state.isMember) {
    content = (
      <>
        <EnterForm state={state} busy={busy} run={run} initialCode={entryCode} />
        {onSignOut && <button type="button" onClick={onSignOut} className="mx-auto block min-h-[44px] px-4 font-semibold text-[var(--muted)] cursor-pointer">خروج</button>}
      </>
    );
  } else {
    const context: ArenaContext = { state, busy, run };
    const published = state.challenges.filter(c => c.status === 'APPROVED');
    const open = (id: string) => go({ name: 'CHALLENGE', id });
    const back = (label: string, to: View) => (
      <button type="button" onClick={() => go(to)} className="min-h-[44px] flex items-center gap-2 font-bold cursor-pointer">
        <ArrowRight className="w-5 h-5" />
        <span>{label}</span>
      </button>
    );

    switch (view.name) {
      case 'TODAY':
        content = <TodayScreen {...context} onOpen={open} onChoose={() => go({ name: 'CHALLENGES' })} />;
        break;
      case 'CHALLENGES':
        content = (
          <ChallengesScreen {...context} onOpen={open} onCreate={() => go({ name: 'CREATE' })} onInvite={() => void share('اختار تحدي وابدأه معانا في ساحة التحديات')} />
        );
        break;
      case 'RANKING': {
        const ranked = published
          .filter(c => c.participants.some(p => p.userId === state.me) && challengePhase(c, state) !== 'UPCOMING')
          .sort((a, b) => Number(challengePhase(a, state) === 'ENDED') - Number(challengePhase(b, state) === 'ENDED'));
        content = (
          <RankingScreen {...context} challenges={ranked} challenge={ranked.find(c => c.id === rankedId) ?? ranked[0]} onPick={setRankedId} onChoose={() => go({ name: 'CHALLENGES' })} />
        );
        break;
      }
      case 'ME':
        content = (
          <MeScreen
            {...context}
            onSignOut={onSignOut}
            onShareWeek={days => void share(days === 0 ? 'أنا في ساحة التحديات. تيجي معايا؟' : `خلّصت ${countDays(days)} الأسبوع ده في ساحة التحديات. تيجي معايا؟`)}
          />
        );
        break;
      case 'CREATE':
        content = (
          <>
            {back('التحديات', { name: 'CHALLENGES' })}
            <h1 className="arena-title text-[28px]">{state.isOwner ? 'نزّل تحدي' : 'اقترح تحدي'}</h1>
            <ChallengeForm
              isProposal={!state.isOwner}
              today={state.today}
              busy={busy}
              onSubmit={input => {
                let id = '';
                void run(async () => {
                  id = await arenaApi.create(input);
                }).then(created => created && go(state.isOwner ? { name: 'CHALLENGE', id } : { name: 'CHALLENGES' }));
              }}
            />
          </>
        );
        break;
      case 'CHALLENGE': {
        const challenge = published.find(c => c.id === view.id);
        content = challenge ? (
          <ChallengeScreen
            key={challenge.id}
            {...context}
            challenge={challenge}
            onBack={() => go({ name: 'CHALLENGES' })}
            onShare={() => void share(`أنا في تحدي "${challenge.title}". تيجي معايا؟`, challenge.id)}
            onRanking={() => {
              setRankedId(challenge.id);
              go({ name: 'RANKING' });
            }}
          />
        ) : (
          <>
            {back('التحديات', { name: 'CHALLENGES' })}
            <p className="arena-panel">التحدي ده خلص أو اتمسح. اختار واحد تاني.</p>
          </>
        );
      }
    }
  }

  const tab: Tab = view.name === 'CREATE' || view.name === 'CHALLENGE' ? 'CHALLENGES' : view.name;
  const menu = state?.isMember && (
    <nav aria-label="أقسام الساحة" className={`arena-nav ${fullPage ? 'arena-nav-page' : 'arena-nav-inside'}`}>
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-current={tab === id ? 'page' : undefined}
          onClick={() => go({ name: id })}
          className={`min-h-[52px] flex flex-col items-center justify-center gap-1 text-[13px] cursor-pointer ${tab === id ? 'font-bold text-[var(--accent)]' : 'font-medium text-[var(--muted)]'}`}
        >
          <Icon className="w-6 h-6" aria-hidden="true" />
          {label}
        </button>
      ))}
    </nav>
  );

  return (
    <div ref={top} className={`arena look-${look} scroll-mt-24 ${fullPage ? (state?.isMember ? 'pb-28' : '') : 'rounded-[28px] p-4'}`}>
      <div className="space-y-5">
        {!fullPage && menu}
        {error && <p role="alert" className="rounded-[18px] p-3.5 font-bold bg-[var(--danger)] text-[var(--bg)]">{error}</p>}
        {notice && <p role="status" className="rounded-[18px] p-3.5 font-bold bg-[var(--accent)] text-[var(--on)] break-words select-text">{notice}</p>}
        {content}
      </div>
      {fullPage && menu}
    </div>
  );
};
