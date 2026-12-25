import React, { useState } from 'react';
import { ChevronLeft, Plus } from 'lucide-react';
import { arenaApi, type ArenaChallenge } from './api';
import { challengePhase, measure } from './compliance';
import { joinLabel } from './ChallengeScreen';
import { ProposalCard } from './ProposalCard';
import { Runner } from './Runner';
import { describeTiming, ShareToggle, type ArenaContext } from './ui';

const OpenChallenge: React.FC<ArenaContext & { challenge: ArenaChallenge; onJoined: () => void }> = ({ challenge, state, busy, run, onJoined }) => {
  const [share, setShare] = useState(false);
  return (
    <article className="arena-panel space-y-4">
      <header className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="arena-title text-xl break-words">{challenge.title}</h3>
          <p className="text-sm text-[var(--muted)]">{describeTiming(challenge, state)}</p>
        </div>
        <span className="text-3xl" aria-hidden="true">{challenge.icon}</span>
      </header>
      <ul className="space-y-1.5 list-disc ps-5 break-words">
        {challenge.tasks.map(t => <li key={t.id}>{t.title}</li>)}
      </ul>
      <ShareToggle checked={share} onChange={setShare} disabled={busy} />
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(() => arenaApi.join(challenge.id, share)).then(joined => joined && onJoined())}
        className="arena-btn arena-btn-main w-full"
      >
        {joinLabel(challenge.participants.length)}
      </button>
    </article>
  );
};

export const ChallengesScreen: React.FC<ArenaContext & { onOpen: (id: string) => void; onCreate: () => void; onInvite: () => void }> = ({
  onOpen,
  onCreate,
  onInvite,
  ...context
}) => {
  const { state } = context;
  const mineIn = (c: ArenaChallenge) => c.participants.find(p => p.userId === state.me);
  const published = state.challenges.filter(c => c.status === 'APPROVED');
  const proposals = state.challenges.filter(c => c.status !== 'APPROVED');
  const ended = (c: ArenaChallenge) => challengePhase(c, state) === 'ENDED';
  const mine = published.filter(c => mineIn(c) && !ended(c));
  const finished = published.filter(c => mineIn(c) && ended(c));
  const open = published.filter(c => !mineIn(c) && !ended(c)).sort((a, b) => b.participants.length - a.participants.length);
  const canPost = state.isOwner || !proposals.some(c => c.status === 'PENDING');

  const row = (c: ArenaChallenge, note: string) => (
    <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="arena-panel w-full flex items-center gap-3.5 text-start cursor-pointer">
      <Runner avatar={state.people[state.me].avatar} size={56} ring={measure(c, mineIn(c)!, state, 'ALL').ring} />
      <span className="flex-1 min-w-0">
        <span className="block font-bold break-words">{c.title}</span>
        <span className="block text-sm text-[var(--muted)]">{note}</span>
      </span>
      <ChevronLeft className="w-5 h-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
    </button>
  );

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <h1 className="arena-title text-[28px]">التحديات</h1>
        {canPost && (
          <button type="button" onClick={onCreate} className="arena-btn arena-btn-main !min-h-[46px] !px-4 !text-[15px]">
            <Plus className="w-5 h-5" />
            <span>{state.isOwner ? 'نزّل تحدي' : 'اقترح تحدي'}</span>
          </button>
        )}
      </header>

      {proposals.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">{state.isOwner ? `مستنيين موافقتك (${proposals.length})` : 'اقتراحك'}</h2>
          {proposals.map(p => <ProposalCard key={p.id} proposal={p} {...context} />)}
        </section>
      )}
      {mine.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">تحدياتك</h2>
          {mine.map(c => row(c, describeTiming(c, state)))}
        </section>
      )}
      <section className="space-y-3">
        <h2 className="font-bold">اختار تحدي</h2>
        {open.map(c => <OpenChallenge key={c.id} challenge={c} {...context} onJoined={() => onOpen(c.id)} />)}
        {open.length === 0 && (
          <p className="arena-panel">
            {state.isOwner ? 'مفيش تحديات تانية دلوقتي. نزّل واحد واعزم ناس عليه.' : 'مفيش تحديات تانية دلوقتي. أول ما ينزل تحدي جديد هتلاقيه هنا، أو اقترح واحد.'}
          </p>
        )}
      </section>
      {finished.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">خلصوا</h2>
          {finished.map(c => row(c, 'شوف النتيجة'))}
        </section>
      )}
      <button type="button" onClick={onInvite} className="arena-btn arena-btn-line w-full">اعزم ناس للساحة</button>
    </>
  );
};
