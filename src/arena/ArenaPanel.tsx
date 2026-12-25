import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Flag, ListChecks, Loader2, Trophy, UserRound } from 'lucide-react';
import { arenaApi, entryLink, OfflineError, parseEntryLink, type ArenaChallenge, type ArenaState, type Tier } from './api';
import { applyTick, keepTick, sendTick, waitingTicks, type Tick } from './outbox';
import { AdminScreens, type AdminPage } from './AdminScreens';
import { ChallengeForm } from './ChallengeForm';
import { ChallengeScreen } from './ChallengeScreen';
import { ChallengesScreen } from './ChallengesScreen';
import { challengePhase } from './compliance';
import { copyText } from './clipboard';
import { DeleteAccount, type OnDeleted } from './DeleteAccount';
import { useLook } from './look';
import { KitForm } from './KitForm';
import { KitScreen } from './KitScreen';
import { MeScreen } from './MeScreen';
import { PrivacyLink } from './Privacy';
import { RankingScreen } from './RankingScreen';
import { randomAvatar } from './Runner';
import { keepState, onThisDay, readState } from './saved';
import { SeriesForm } from './SeriesForm';
import { SeriesScreen } from './SeriesScreen';
import { FriendOffer, invitesLeft, LAW } from './Friends';
import { kitParts, seriesSteps } from './tiers';
import { TodayScreen } from './TodayScreen';
import { VaultScreens, type VaultPage } from './VaultScreens';
import { newerVersion, openVersion } from './version';
import { countDays, Field, ProfileFields, type ArenaContext, type RunAction } from './ui';
import './arena.css';

const REFRESH_MS = 180000;
/** After this long without an answer, the kept state is shown while waiting. */
const PATIENCE_MS = 3000;
const withTicks = (state: ArenaState | null): ArenaState | null => state && waitingTicks(state.me).reduce(applyTick, state);

/** Loads the arena and keeps it fresh while the page is visible. `keeps`: it also opens without a connection. */
function useArena(keeps: boolean) {
  const [state, setState] = useState<ArenaState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const sending = useRef(new Set<string>());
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
      if (keeps) keepState(next);
      setState(withTicks(next));
      setOffline(false);
      if (!quiet) setError(null);
      flush.current(next.me);
    } catch (e) {
      if (request !== latest.current) return;
      if (e instanceof OfflineError && showKept()) return;
      if (!quiet) setError((e as Error).message);
    }
  }, []);

  /** What is on the screen or kept on this phone, moved to today. false when there is nothing to show. */
  const showKept = (): boolean => {
    const last = confirmed.current ?? (keeps ? readState() : null);
    if (!last) return false;
    confirmed.current = onThisDay(last);
    setState(withTicks(confirmed.current));
    setOffline(true);
    return true;
  };

  /** Sends one kept tick after everything before it. true unless the server refused it. */
  const deliver = useCallback(
    async (tick: Tick): Promise<boolean> => {
      sending.current.add(tick.id);
      waiting.current++;
      const result = queue.current.then(() => sendTick(tick));
      queue.current = result.catch(() => undefined);
      let problem: string | null = null;
      let saved = false;
      try {
        saved = await result;
        setOffline(!saved);
      } catch (e) {
        problem = (e as Error).message;
      }
      sending.current.delete(tick.id);
      waiting.current--;
      if (waiting.current === 0) {
        if (problem) setState(withTicks(confirmed.current));
        if (saved || problem) await refresh(true);
      }
      if (problem) setError(problem);
      return problem === null;
    },
    [refresh]
  );

  // Ticks made without a connection, or just before the page was closed.
  const flush = useRef<(user: string) => void>(() => {});
  flush.current = user => {
    for (const tick of waitingTicks(user)) if (!sending.current.has(tick.id)) void deliver(tick);
  };

  const tick = useCallback<ArenaContext['tick']>(
    input => {
      if (!confirmed.current) return Promise.resolve(false);
      const kept: Tick = { ...input, id: crypto.randomUUID(), user: confirmed.current.me };
      setError(null);
      keepTick(kept);
      setState(s => s && applyTick(s, kept));
      return deliver(kept);
    },
    [deliver]
  );

  useEffect(() => {
    void refresh(false);
    const slow = window.setTimeout(() => confirmed.current || showKept(), PATIENCE_MS);
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true);
    };
    const timer = window.setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('online', refreshIfVisible);
    return () => {
      latest.current++;
      window.clearTimeout(slow);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('online', refreshIfVisible);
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
        if (problem) setState(withTicks(confirmed.current));
        await refresh(problem !== null);
      }
      if (problem) setError(problem);
      if (!preview) setBusy(false);
      return problem === null;
    },
    [refresh]
  );

  return { state, error, busy, offline, run, tick, retry: () => refresh(false) };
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
      <h2 className="arena-title text-2xl">إنت مين؟</h2>
      {!state.isOwner && (
        <Field label="لينك الدعوة">
          <input required dir="ltr" value={link} onChange={e => setLink(e.target.value)} className="arena-input" />
        </Field>
      )}
      <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">يلا نبدأ</button>
      <PrivacyLink />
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
type View =
  | { name: Tab | 'CREATE' | 'CREATE_SERIES' | 'CREATE_KIT' }
  | { name: 'CHALLENGE' | 'SERIES' | 'KIT' | 'EDIT'; id: string }
  | { name: 'ADMIN'; page: AdminPage }
  | { name: 'VAULT'; page: VaultPage };

/** Kept in the browser's own history, so the phone's back button goes back one screen. */
interface Place {
  view: View;
  before: View | null;
}
const placeNow = (): Place | undefined => window.history.state?.mermah;
const savePlace = (place: Place, method: 'pushState' | 'replaceState') => window.history[method]({ mermah: place }, '');
const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
/** Screens with nothing half-written in them, so the page can be opened again. */
const isCalm = (view: View) => ['TODAY', 'CHALLENGES', 'RANKING', 'CHALLENGE', 'SERIES', 'KIT'].includes(view.name);
const isForm = (view: View) => view.name.startsWith('CREATE') || view.name === 'EDIT';

/**
 * The whole challenge arena. On the friends' page it fills the screen (`fullPage`);
 * inside MASAAR it is a card with its own menu on top.
 */
export const ArenaPanel: React.FC<{
  entryCode?: string;
  openChallengeId?: string | null;
  fullPage?: boolean;
  onSignOut?: () => void;
  onDeleted?: OnDeleted;
}> = ({ entryCode = '', openChallengeId = null, fullPage = false, onSignOut, onDeleted }) => {
  const { state, error, busy, offline, run, tick, retry } = useArena(fullPage);
  const [view, setView] = useState<View>(
    () => (fullPage && placeNow()?.view) || (openChallengeId ? { name: 'CHALLENGE', id: openChallengeId } : { name: 'TODAY' })
  );
  const [rankedId, setRankedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  const look = useLook();
  const [tier, setTier] = useState<Tier>('SHORT');
  const top = useRef<HTMLDivElement>(null);

  // Counted once a day. The owner sees rough times only, and the privacy page says so.
  const openedOn = state?.isMember ? state.today : null;
  useEffect(() => {
    if (openedOn && !offline) arenaApi.seen().catch(e => console.warn('Visit not counted:', e));
  }, [openedOn, offline]);

  const show = (next: View) => {
    setNotice(null);
    setView(next);
    if (fullPage) window.scrollTo(0, 0);
    else top.current?.scrollIntoView({ block: 'start' });
  };

  useEffect(() => {
    if (!fullPage) return;
    if (!placeNow()) savePlace({ view, before: null }, 'replaceState');
    const onBack = () => show(placeNow()?.view ?? { name: 'TODAY' });
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [fullPage]);

  // A new version opens by itself when you come back to the page, or with your next tap on the menu.
  const newer = useRef<string | null>(null);
  const canReload = useRef(false);
  canReload.current = isCalm(view) && !busy;
  useEffect(() => {
    if (!fullPage) return;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      newer.current = await newerVersion();
      const isTyping = [...document.querySelectorAll('input')].some(box => box.type !== 'checkbox' && box.value);
      if (newer.current && canReload.current && !isTyping) openVersion(newer.current);
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [fullPage]);

  const go = (next: View) => {
    if (fullPage && !same(next, view)) {
      const before = placeNow()?.before ?? null;
      // Going back must never reopen a form that was already sent.
      if (isForm(view)) {
        if (before && same(before, next)) return window.history.back();
        savePlace({ view: next, before }, 'replaceState');
      } else savePlace({ view: next, before: view }, 'pushState');
    }
    show(next);
  };

  /** The page's own back button. It uses the phone's history when that leads to the same place. */
  const up = (to: View) => {
    const before = placeNow()?.before;
    if (fullPage && before && same(before, to)) window.history.back();
    else go(to);
  };

  const share = async (text: string, challengeId?: string, code = state?.invite?.code) => {
    if (!code) return;
    const url = entryLink(code, challengeId);
    // The copy comes first, so it is there even where the phone's share sheet does not open.
    const copying = copyText(`${text}\n${url}`);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ title: 'مِرماح', text, url }).catch(() => {});
    setNotice((await copying) ? 'الدعوة اتنسخت. الصقها لصاحبك.' : 'الدعوة ماتنسختش. جرّب تاني.');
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
  } else if (view.name === 'VAULT') {
    // Open to people the owner removed too: what they wrote is theirs.
    content = (
      <VaultScreens
        user={state.me}
        page={view.page}
        onPage={page => (page.at === 'HOME' ? up : go)({ name: 'VAULT', page })}
        onLeave={() => up({ name: 'ME' })}
      />
    );
  } else if (!state.isMember) {
    content = (
      <>
        {state.removed && (
          <section role="status" className="arena-panel space-y-2">
            <h2 className="arena-title text-2xl">{state.removed.canReturn ? 'خرجت من مِرماح' : 'حسابك موقوف'}</h2>
            {state.removed.reason && <p className="font-semibold break-words">السبب: {state.removed.reason}</p>}
            <p className="text-[15px] text-[var(--muted)]">{state.removed.canReturn ? 'صلّح السبب، وارجع بلينك من صاحبك.' : 'لو شايف إن ده غلط، كلّم اللي بعتلك الدعوة.'}</p>
          </section>
        )}
        {(!state.removed || state.removed.canReturn) && <EnterForm state={state} busy={busy} run={run} tick={tick} initialCode={entryCode} />}
        {fullPage && state.removed && <button type="button" onClick={() => go({ name: 'VAULT', page: { at: 'HOME' } })} className="arena-btn arena-btn-line w-full">خزنتك السرية</button>}
        {onSignOut && <button type="button" onClick={onSignOut} className="mx-auto block min-h-[44px] px-4 font-semibold text-[var(--muted)] cursor-pointer">خروج</button>}
        {onDeleted && !state.isOwner && <DeleteAccount user={state.me} onDeleted={onDeleted} />}
      </>
    );
  } else {
    const context: ArenaContext = { state, busy, run, tick };
    const published = state.challenges.filter(c => c.status === 'APPROVED');
    const invite = () => void share(state.invite?.limit ? `${LAW} معايا ${invitesLeft(state.invite.limit)} بس، واخترتك إنت.` : `${LAW} واخترتك إنت تدخل معايا.`);
    const inviteTo = (c: ArenaChallenge) => {
      const isIn = c.participants.some(p => p.userId === state.me);
      // An invitation to worship does not say that you are in it.
      void share(c.isWorship || !isIn ? `تحدي "${c.title}" في مِرماح. تيجي؟` : `أنا في تحدي "${c.title}" وناقصني إنت. ${LAW}`, c.id);
    };
    const open = (id: string) => go({ name: 'CHALLENGE', id });
    const back = (label: string, to: View) => (
      <button type="button" onClick={() => up(to)} className="min-h-[44px] flex items-center gap-2 font-bold cursor-pointer">
        <ArrowRight className="w-5 h-5" />
        <span>{label}</span>
      </button>
    );

    switch (view.name) {
      case 'TODAY':
        content = <TodayScreen {...context} onOpen={open} onChoose={() => go({ name: 'CHALLENGES' })} onProtect={() => go({ name: 'ME' })} onInvite={invite} onInviteTo={inviteTo} />;
        break;
      case 'CHALLENGES':
        content = (
          <ChallengesScreen
            {...context}
            tier={tier}
            onTier={setTier}
            onOpen={open}
            onOpenSeries={id => go({ name: 'SERIES', id })}
            onOpenKit={id => go({ name: 'KIT', id })}
            onEdit={id => go({ name: 'EDIT', id })}
            onCreate={() => go({ name: 'CREATE' })}
            onInvite={invite}
          />
        );
        break;
      case 'RANKING': {
        const ranked = published
          .filter(c => !c.isWorship && c.participants.some(p => p.userId === state.me && !p.waiting) && challengePhase(c, state) !== 'UPCOMING')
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
            onDeleted={onDeleted}
            onInvite={invite}
            // Inside MASAAR it would be a second vault, because a browser keeps each address apart.
            onVault={fullPage ? () => go({ name: 'VAULT', page: { at: 'HOME' } }) : undefined}
            onAdmin={() => go({ name: 'ADMIN', page: 'HOME' })}
            onShareWeek={days => void share(days === 0 ? 'أنا في مِرماح. تيجي معايا؟' : `خلّصت ${countDays(days)} الأسبوع ده في مِرماح. تيجي معايا؟`)}
          />
        );
        break;
      case 'CREATE':
        content = (
          <>
            {back('التحديات', { name: 'CHALLENGES' })}
            <h1 className="arena-title text-[28px]">{state.isOwner ? 'نزّل تحدي' : 'اقترح تحدي'}</h1>
            <ChallengeForm
              mode={state.isOwner ? 'POST' : 'PROPOSE'}
              rules={state.rules}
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
      case 'CREATE_SERIES':
        content = (
          <>
            {back('إدارة مِرماح', { name: 'ADMIN', page: 'HOME' })}
            <h1 className="arena-title text-[28px]">سلسلة جديدة</h1>
            <SeriesForm
              today={state.today}
              busy={busy}
              onSubmit={input => {
                let id = '';
                void run(async () => {
                  id = await arenaApi.createSeries(input);
                }).then(created => created && go({ name: 'SERIES', id }));
              }}
            />
          </>
        );
        break;
      case 'CREATE_KIT':
        content = (
          <>
            {back('إدارة مِرماح', { name: 'ADMIN', page: 'HOME' })}
            <h1 className="arena-title text-[28px]">طقم جديد</h1>
            <KitForm
              today={state.today}
              rules={state.rules}
              busy={busy}
              onSubmit={input => {
                let id = '';
                void run(async () => {
                  id = await arenaApi.createKit(input);
                }).then(created => created && go({ name: 'KIT', id }));
              }}
            />
          </>
        );
        break;
      case 'ADMIN':
        content = (
          <AdminScreens
            {...context}
            page={view.page}
            onPage={page => (page === 'HOME' ? up : go)({ name: 'ADMIN', page })}
            onLeave={() => up({ name: 'ME' })}
            onProposals={() => go({ name: 'CHALLENGES' })}
            onSeries={() => go({ name: 'CREATE_SERIES' })}
            onKit={() => go({ name: 'CREATE_KIT' })}
            onInvite={() => void share('اختار تحدي وابدأه معانا في مِرماح', undefined, state.entryCode ?? undefined)}
            onOpen={open}
          />
        );
        break;
      case 'SERIES':
        content = (
          <SeriesScreen {...context} title={state.series[view.id]} steps={seriesSteps(view.id, state)} onBack={() => up({ name: 'CHALLENGES' })} onOpen={open} />
        );
        break;
      case 'KIT':
        content = <KitScreen {...context} title={state.kits[view.id]} parts={kitParts(view.id, state)} onBack={() => up({ name: 'CHALLENGES' })} onOpen={open} />;
        break;
      case 'EDIT': {
        const target = state.challenges.find(c => c.id === view.id);
        const isPublished = target?.status === 'APPROVED';
        const done: View = isPublished ? { name: 'CHALLENGE', id: view.id } : { name: 'CHALLENGES' };
        content = (
          <>
            {back('ارجع', done)}
            <h1 className="arena-title text-[28px]">عدّل التحدي</h1>
            {target && (
              <ChallengeForm
                mode={isPublished ? 'EDIT_PUBLISHED' : 'EDIT_PROPOSAL'}
                today={state.today}
                busy={busy}
                rules={state.rules}
                initial={{
                  title: target.title,
                  icon: target.icon,
                  days: target.durationDays,
                  // An old proposal can only start from today on.
                  startDate: !isPublished && target.startDate < state.today ? state.today : target.startDate,
                  tasks: target.tasks.filter(t => !t.private).map(t => t.title),
                  isWorship: target.isWorship,
                  isRoutine: target.isRoutine,
                  privateTasks: target.tasks.filter(t => t.private).map(t => t.title),
                  credit: target.credit
                }}
                onSubmit={input => void run(() => arenaApi.edit(target.id, input)).then(saved => saved && go(done))}
              />
            )}
          </>
        );
        break;
      }
      case 'CHALLENGE': {
        const challenge = published.find(c => c.id === view.id);
        content = challenge ? (
          <ChallengeScreen
            key={challenge.id}
            {...context}
            challenge={challenge}
            onBack={() => up({ name: 'CHALLENGES' })}
            onShare={() => inviteTo(challenge)}
            onEdit={() => go({ name: 'EDIT', id: challenge.id })}
            onSeries={() => go({ name: 'SERIES', id: challenge.seriesId! })}
            onKit={() => go({ name: 'KIT', id: challenge.kitId! })}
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

  const tab: Tab = view.name === 'ADMIN' || view.name === 'VAULT' || view.name === 'CREATE_SERIES' || view.name === 'CREATE_KIT'
    ? 'ME'
    : view.name === 'CREATE' || view.name === 'EDIT' || view.name === 'CHALLENGE' || view.name === 'SERIES' || view.name === 'KIT'
      ? 'CHALLENGES'
      : view.name;
  const menu = state?.isMember && (
    <nav aria-label="أقسام مِرماح" className={`arena-nav ${fullPage ? 'arena-nav-page' : 'arena-nav-inside'}`}>
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-current={tab === id ? 'page' : undefined}
          onClick={() => {
            go({ name: id });
            if (newer.current && canReload.current) openVersion(newer.current);
          }}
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
        {offline && <p role="status" className="rounded-[18px] p-3.5 font-semibold bg-[var(--raise)]">النت مقطوع أو ضعيف. دي آخر حاجة اتحفظت عندك، وعلاماتك هتتبعت لوحدها أول ما النت يرجع.</p>}
        {state?.isMember && entryCode && <FriendOffer {...{ state, busy, run, tick }} code={entryCode} />}
        {content}
      </div>
      {fullPage && menu}
      <div role="status" className="fixed inset-x-4 bottom-24 z-30 pointer-events-none">
        {notice && <p className="mx-auto max-w-sm rounded-[18px] p-3.5 text-center font-bold bg-[var(--accent)] text-[var(--on)] shadow-lg">{notice}</p>}
      </div>
    </div>
  );
};
