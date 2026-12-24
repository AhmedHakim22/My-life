import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Plus } from 'lucide-react';
import { arenaApi, entryLink, parseEntryLink, type ArenaState } from './api';
import { challengePhase } from './compliance';
import { ChallengeDetail, ChallengeTile } from './ChallengeCard';
import { ChallengeForm } from './ChallengeForm';
import { ProposalCard } from './ProposalCard';
import { Field, ProfileFields, randomAvatar, type ArenaContext } from './ui';
import './arena.css';

const REFRESH_MS = 180000;

/** Loads the arena and keeps it fresh while the page is visible. */
function useArena() {
  const [state, setState] = useState<ArenaState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const refresh = useCallback(async (quiet: boolean) => {
    const request = ++latest.current;
    try {
      const next = await arenaApi.state();
      // A slow older answer must not replace a newer one.
      if (request !== latest.current) return;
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

  const run = useCallback(
    async (action: () => Promise<unknown>): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        await action();
        await refresh(false);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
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
      <h2 className="arena-title text-2xl text-white">فاضل اسمك ورمزك</h2>
      {!state.isOwner && (
        <Field label="لينك الدخول">
          <input required dir="ltr" value={link} onChange={e => setLink(e.target.value)} className="arena-input" />
        </Field>
      )}
      <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
      <button type="submit" disabled={busy} className="arena-btn arena-btn-light w-full">ادخل الساحة</button>
    </form>
  );
};

const ProfileView: React.FC<ArenaContext & { onSaved: () => void }> = ({ state, busy, run, onSaved }) => {
  const mine = state.people[state.me];
  const [name, setName] = useState(mine.name);
  const [avatar, setAvatar] = useState(mine.avatar);
  const others = Object.entries(state.people).filter(([id]) => id !== state.me);
  return (
    <div className="space-y-4">
      <form
        onSubmit={e => {
          e.preventDefault();
          void run(() => arenaApi.enter('', name, avatar)).then(saved => saved && onSaved());
        }}
        className="arena-panel space-y-5"
      >
        <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
        <button type="submit" disabled={busy} className="arena-btn arena-btn-light w-full">احفظ</button>
      </form>
      {state.isOwner && (
        <section className="arena-panel space-y-3">
          <h3 className="arena-title text-xl text-white">إدارة الساحة</h3>
          <ul>
            {others.map(([id, person]) => (
              <li key={id} className="flex items-center gap-3 min-h-[48px]">
                <span className="text-2xl" aria-hidden="true">{person.avatar}</span>
                <span className="flex-1 truncate text-white">{person.name}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`تخرّج ${person.name} من الساحة؟ الحساب ده مش هيقدر يدخل تاني.`)) void run(() => arenaApi.block(id));
                  }}
                  className="min-h-[44px] px-2 text-sm font-bold text-[#ff917a] cursor-pointer"
                >
                  خرّجه
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm('تغيّر لينك الدخول؟ اللينك القديم هيقف، واللي جوه هيفضلوا جوه.')) void run(arenaApi.newCode);
            }}
            className="arena-btn arena-btn-line w-full"
          >
            غيّر لينك الدخول
          </button>
        </section>
      )}
    </div>
  );
};

type View = { name: 'HOME' } | { name: 'CREATE' } | { name: 'PROFILE' } | { name: 'CHALLENGE'; id: string };

/** The whole challenge arena. Used inside MASAAR and on the friends' page. */
export const ArenaPanel: React.FC<{ entryCode?: string; openChallengeId?: string | null }> = ({ entryCode = '', openChallengeId = null }) => {
  const { state, error, busy, run, retry } = useArena();
  const [view, setView] = useState<View>(openChallengeId ? { name: 'CHALLENGE', id: openChallengeId } : { name: 'HOME' });
  const [picked, setPicked] = useState<'MINE' | 'OPEN' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const go = (next: View) => {
    setNotice(null);
    setView(next);
    top.current?.scrollIntoView({ block: 'start' });
  };

  const share = async (challengeId?: string) => {
    if (!state?.entryCode) return;
    const url = entryLink(state.entryCode, challengeId);
    const title = state.challenges.find(c => c.id === challengeId)?.title;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'ساحة التحديات', text: title ? `أنا في تحدي "${title}". تيجي معايا؟` : 'اختار تحدي وابدأه معانا', url });
      } else {
        await navigator.clipboard.writeText(url);
        setNotice('اللينك اتنسخ، ابعته لأي حد.');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setNotice(url);
    }
  };

  const messages = (
    <>
      {error && <p role="alert" className="rounded-2xl p-3.5 text-base font-bold bg-[#ff917a] text-[var(--ink)]">{error}</p>}
      {notice && <p role="status" className="rounded-2xl p-3.5 text-base font-bold bg-[#5fdcae] text-[var(--ink)] break-all select-text">{notice}</p>}
    </>
  );

  let content: React.ReactNode;
  if (!state) {
    content = error ? (
      <button type="button" onClick={() => void retry()} className="arena-btn arena-btn-light w-full">جرّب تاني</button>
    ) : (
      <div className="py-16 flex justify-center" role="status" aria-label="جاري التحميل">
        <Loader2 className="w-8 h-8 text-white animate-spin" />
      </div>
    );
  } else if (!state.isMember) {
    content = <EnterForm state={state} busy={busy} run={run} initialCode={entryCode} />;
  } else {
    const context: ArenaContext = { state, busy, run };
    const isMine = (c: ArenaState['challenges'][number]) => c.participants.some(p => p.userId === state.me);
    const published = state.challenges.filter(c => c.status === 'APPROVED');
    const proposals = state.challenges.filter(c => c.status !== 'APPROVED');
    const canPost = state.isOwner || !proposals.some(c => c.status === 'PENDING');
    const postLabel = state.isOwner ? 'نزّل تحدي' : 'اقترح تحدي';
    const mine = published.filter(c => isMine(c) && challengePhase(c, state) !== 'ENDED');
    const finished = published.filter(c => isMine(c) && challengePhase(c, state) === 'ENDED');
    const open = published
      .filter(c => !isMine(c) && challengePhase(c, state) !== 'ENDED')
      .sort((a, b) => b.participants.length - a.participants.length);
    const tab = picked ?? (mine.length > 0 ? 'MINE' : 'OPEN');
    const challenge = view.name === 'CHALLENGE' ? published.find(c => c.id === view.id) : undefined;

    if (view.name !== 'HOME') {
      content = (
        <>
          <button type="button" onClick={() => go({ name: 'HOME' })} className="min-h-[44px] flex items-center gap-2 text-base font-bold text-white cursor-pointer">
            <ArrowRight className="w-5 h-5" />
            <span>كل التحديات</span>
          </button>
          {view.name === 'CREATE' && (
            <div className="arena-panel text-white">
              <h2 className="arena-title text-2xl mb-4">{postLabel}</h2>
              <ChallengeForm
                isProposal={!state.isOwner}
                today={state.today}
                busy={busy}
                onSubmit={input => {
                  let id = '';
                  void run(async () => {
                    id = await arenaApi.create(input);
                  }).then(created => created && go(state.isOwner ? { name: 'CHALLENGE', id } : { name: 'HOME' }));
                }}
              />
            </div>
          )}
          {view.name === 'PROFILE' && <ProfileView {...context} onSaved={() => go({ name: 'HOME' })} />}
          {view.name === 'CHALLENGE' &&
            (challenge ? (
              <ChallengeDetail key={challenge.id} challenge={challenge} {...context} onShare={() => void share(challenge.id)} onClosed={() => go({ name: 'HOME' })} />
            ) : (
              <p className="arena-panel text-base text-white">التحدي ده خلص أو اتمسح. اختار واحد تاني.</p>
            ))}
        </>
      );
    } else {
      const tabs = [
        { id: 'MINE', label: 'تحدياتي', count: mine.length },
        { id: 'OPEN', label: 'اختار تحدي', count: open.length }
      ] as const;
      content = (
        <>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => go({ name: 'PROFILE' })}
              aria-label="عدّل اسمك ورمزك"
              className="w-12 h-12 shrink-0 rounded-full bg-white grid place-items-center text-2xl cursor-pointer"
            >
              {state.people[state.me].avatar}
            </button>
            <p className="arena-title flex-1 min-w-0 truncate text-2xl text-white">{state.people[state.me].name}</p>
            {canPost && (
              <button type="button" onClick={() => go({ name: 'CREATE' })} className="arena-btn arena-btn-light">
                <Plus className="w-5 h-5" />
                <span>{postLabel}</span>
              </button>
            )}
          </div>

          {proposals.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-base font-bold text-white">{state.isOwner ? `مستنيين موافقتك (${proposals.length})` : 'اقتراحك'}</h3>
              {proposals.map(p => <ProposalCard key={p.id} proposal={p} {...context} />)}
            </section>
          )}

          <div className="grid grid-cols-2 border-b-2 border-[var(--line)]">
            {tabs.map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => setPicked(id)}
                className={`min-h-[52px] -mb-0.5 text-lg font-bold cursor-pointer ${
                  tab === id ? 'text-white border-b-4 border-white' : 'text-[var(--muted)]'
                }`}
              >
                {label} {count > 0 && <span className="font-medium">({count})</span>}
              </button>
            ))}
          </div>

          {tab === 'MINE' && mine.map(c => <ChallengeTile key={c.id} challenge={c} {...context} onOpen={() => go({ name: 'CHALLENGE', id: c.id })} />)}
          {tab === 'OPEN' &&
            open.map(c => (
              <ChallengeTile key={c.id} challenge={c} {...context} onJoined={() => go({ name: 'CHALLENGE', id: c.id })} />
            ))}

          {tab === 'MINE' && mine.length === 0 && (
            <div className="arena-panel space-y-4 text-center">
              <p className="text-base text-white">لسه مادخلتش أي تحدي.</p>
              <button type="button" onClick={() => setPicked('OPEN')} className="arena-btn arena-btn-light w-full">اختار تحدي</button>
            </div>
          )}
          {tab === 'OPEN' && open.length === 0 && (
            <div className="arena-panel space-y-4 text-center">
              <p className="text-base text-white">
                {state.isOwner ? 'مفيش تحديات تانية دلوقتي. نزّل واحد واعزم ناس عليه.' : 'مفيش تحديات تانية دلوقتي. أول ما ينزل تحدي جديد هتلاقيه هنا، أو اقترح واحد.'}
              </p>
              {canPost && (
                <button type="button" onClick={() => go({ name: 'CREATE' })} className="arena-btn arena-btn-light w-full">{postLabel}</button>
              )}
            </div>
          )}

          {tab === 'MINE' && finished.length > 0 && (
            <section className="space-y-1">
              <h3 className="text-sm font-bold text-[var(--muted)]">خلصوا</h3>
              {finished.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => go({ name: 'CHALLENGE', id: c.id })}
                  className="w-full min-h-[52px] flex items-center gap-3 text-right text-base font-bold text-white border-b border-[var(--line)] cursor-pointer"
                >
                  <span aria-hidden="true">{c.icon}</span>
                  <span className="flex-1 truncate">{c.title}</span>
                  <span className="text-sm text-[var(--muted)]">الترتيب النهائي</span>
                </button>
              ))}
            </section>
          )}

          <button type="button" onClick={() => void share()} className="arena-btn arena-btn-line w-full">اعزم ناس للساحة</button>
        </>
      );
    }
  }

  return (
    <div ref={top} className="arena space-y-4 scroll-mt-24">
      {messages}
      {content}
    </div>
  );
};
