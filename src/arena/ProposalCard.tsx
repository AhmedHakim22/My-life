import React from 'react';
import { arenaApi, type ArenaChallenge } from './api';
import { tierOf } from './tiers';
import { shortName } from './names';
import { countDays, type ArenaContext } from './ui';

/** A challenge that is not published yet: the owner decides on it, the author follows it. */
export const ProposalCard: React.FC<ArenaContext & { proposal: ArenaChallenge; onEdit: () => void }> = ({ proposal, onEdit, state, busy, run }) => {
  const isMine = proposal.createdBy === state.me;
  const author = proposal.createdBy ? state.people[proposal.createdBy]?.name : undefined;
  const rejected = proposal.status === 'REJECTED';
  const remove = () => {
    if (rejected || window.confirm('تسحب الاقتراح ده؟')) void run(() => arenaApi.remove(proposal.id));
  };

  return (
    <article className="arena-panel space-y-3">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="arena-title text-xl break-words">{proposal.title}</h3>
          <p className="text-sm text-[var(--muted)]">
            {tierOf(proposal.durationDays).name}، {countDays(proposal.durationDays)}{proposal.isWorship && '، عبادة'}{!isMine && author && `، اقتراح ${shortName(author)}`}
          </p>
        </div>
        <span className="text-3xl" aria-hidden="true">{proposal.icon}</span>
      </header>
      {isMine ? (
        <>
          <p className="text-base">
            {rejected ? 'ما اتقبلش المرة دي. جرّب تقترح غيره.' : 'مستني الموافقة. أول ما يتوافق عليه هينزل للكل.'}
          </p>
          <button type="button" disabled={busy} onClick={remove} className="arena-btn arena-btn-line w-full">
            {rejected ? 'تمام، شيله' : 'اسحب الاقتراح'}
          </button>
        </>
      ) : (
        <>
          <ul className="space-y-1.5 text-base list-disc pr-5 break-words">
            {proposal.tasks.map(t => <li key={t.id}>{t.title}</li>)}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => void run(() => arenaApi.review(proposal.id, true))} className="arena-btn arena-btn-main">
              وافق وانشره
            </button>
            <button type="button" disabled={busy} onClick={onEdit} className="arena-btn arena-btn-line">عدّل</button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`ترفض "${proposal.title}"؟`)) void run(() => arenaApi.review(proposal.id, false));
              }}
              className="col-span-2 min-h-[44px] font-bold text-[var(--danger)] cursor-pointer"
            >
              ارفض
            </button>
          </div>
        </>
      )}
    </article>
  );
};
