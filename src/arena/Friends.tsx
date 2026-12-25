import React, { useEffect, useState } from 'react';
import { Share2 } from 'lucide-react';
import { arenaApi, entryLink, type ArenaChallenge, type FriendLink } from './api';
import { CopyButton } from './CopyLine';
import { shortName } from './names';
import { Runner } from './Runner';
import { count, Logo, type ArenaContext } from './ui';

/** The rule of the whole place, in one line. */
export const LAW = 'مِرماح ما بيتلعبش لوحدك.';

export const invitesLeft = (n: number) => count(n, 'دعوة واحدة', 'دعوتين', 'دعوات', 'دعوة');

/** A place for each invitation. One fills when a friend enters, not when the link is sent. */
export const InviteCard: React.FC<ArenaContext & { onInvite: () => void }> = ({ state, busy, run, onInvite }) => {
  const { limit, used } = state.invite!;
  const left = limit === null ? Infinity : Math.max(0, limit - used);
  const friends = state.friends.map(id => ({ id, ...state.people[id] })).filter(f => f.name);
  return (
    <section className="arena-panel space-y-4">
      <div>
        <h2 className="arena-title text-xl">{limit === null ? 'اعزم اللي إنت عايزه' : left === 0 ? 'دعواتك كملت' : `معاك ${invitesLeft(left)}`}</h2>
        <p className="text-[15px] leading-relaxed text-[var(--muted)]">
          {limit === null
            ? 'إنت صاحب المكان، فدعواتك من غير عدد. واللي يدخل بلينكك هيبقى صاحبك هنا.'
            : left === 0
              ? 'اللي عزمتهم دخلوا كلهم. لينكك لسه شغّال ليهم، عشان يدخلوا معاك أي تحدي.'
              : 'لأقرب الناس ليك. الدعوة بتتحسب لما صاحبك يدخل، مش لما تبعت اللينك.'}
        </p>
      </div>
      {limit !== null && limit <= 10 && <ul className="flex flex-wrap justify-center gap-3" aria-label={`${used} من ${limit} دخلوا`}>
        {Array.from({ length: limit }, (_, i) => (
          <li key={i} className={`w-12 h-12 rounded-full grid place-items-center ${i < used ? 'bg-[var(--raise)]' : 'border-2 border-dashed border-[var(--miss)]'}`}>
            {i < used && <Logo size={26} />}
          </li>
        ))}
      </ul>}
      <button type="button" onClick={onInvite} className="arena-btn arena-btn-main w-full">
        <Share2 className="w-5 h-5" aria-hidden="true" />
        <span>{left === 0 ? 'ابعت لينكك لأصحابك' : 'اعزم صاحبك'}</span>
      </button>
      <CopyButton text={entryLink(state.invite!.code)} label="انسخ لينك الدعوة" />
      {friends.length > 0 && (
        <div className="pt-4 border-t border-[var(--line)]">
          <h3 className="mb-3 font-bold">أصحابك هنا</h3>
          <ul className="grid grid-cols-4 gap-x-2 gap-y-4">
            {friends.map(f => (
              <li key={f.id} className="min-w-0 flex flex-col items-center gap-1.5">
                <Runner avatar={f.avatar} days={f.days} size={48} />
                <span className="max-w-full text-center text-[13px] leading-snug break-words">{shortName(f.name)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (window.confirm('تعمل لينك جديد؟ القديم هيقف، وأصحابك اللي دخلوا هيفضلوا معاك.')) void run(arenaApi.newInvite);
        }}
        className="mx-auto block min-h-[44px] px-3 text-sm font-semibold text-[var(--muted)] underline underline-offset-4 cursor-pointer"
      >
        اللينك وصل لحد غريب؟ غيّره
      </button>
    </section>
  );
};

const Rider: React.FC<{ avatar?: string; name: string; note?: string }> = ({ avatar, name, note }) => (
  <div className="flex-1 min-w-0 flex flex-col items-center text-center">
    {avatar ? (
      <Runner avatar={avatar} size={84} />
    ) : (
      <span className="w-[84px] h-[84px] rounded-full border-[3px] border-dashed border-[var(--miss)] grid place-items-center opacity-70" aria-hidden="true"><Logo size={36} /></span>
    )}
    <p className="mt-2.5 max-w-full font-bold break-words">{name}</p>
    {note && <p className="mt-0.5 text-sm text-[var(--muted)]">{note}</p>}
  </div>
);

/** You and a friend facing each other, or an empty place while you wait for one. */
export const FaceToFace: React.FC<Pick<ArenaContext, 'state'> & { challenge: ArenaChallenge; onInvite: () => void }> = ({ state, challenge, onInvite }) => {
  const me = challenge.participants.find(p => p.userId === state.me);
  if (!me) return null;
  const mine = state.people[state.me];
  if (me.waiting) {
    return (
      <section className="arena-panel space-y-4">
        <div className="flex items-start">
          <Rider avatar={mine.avatar} name="إنت" />
          <Rider name="مين قدامك؟" />
        </div>
        <div className="text-center">
          <h2 className="arena-title text-xl">مستنيين الفارس التاني</h2>
          <p className="text-[15px] leading-relaxed text-[var(--muted)]">
            {challenge.isWorship
              ? 'أول ما أي صاحب ليك يدخل مِرماح، التحدي هيبدأ معاك.'
              : 'أول ما واحد من أصحابك يدخل نفس التحدي، هتبدأوا سوا. وأيامك هتتحسب من ساعتها.'}
          </p>
        </div>
        <button type="button" onClick={onInvite} className="arena-btn arena-btn-main w-full">
          <Share2 className="w-5 h-5" aria-hidden="true" />
          <span>ابعته لصاحبك</span>
        </button>
      </section>
    );
  }
  if (challenge.isWorship || !state.started) return null;
  const friends = challenge.participants.filter(p => challenge.friendsIn.includes(p.userId) && state.people[p.userId]).sort((a, b) => b.completedDays.length - a.completedDays.length);
  if (friends.length === 0) {
    return <p className="arena-panel text-[15px] leading-relaxed">مفيش حد من أصحابك هنا دلوقتي. كمّل عادي، أيامك ونقاطك زي ما هي.</p>;
  }
  const note = (days: string[]) => (days.includes(state.today) ? 'خلّص النهارده' : 'لسه النهارده');
  const more = friends.length - 1;
  return (
    <section className="arena-panel" aria-label="إنت وأصحابك">
      <div className="flex items-start">
        <Rider avatar={mine.avatar} name="إنت" note={me.completedDays.includes(state.today) ? 'خلّصت النهارده' : 'لسه النهارده'} />
        <Rider avatar={state.people[friends[0].userId].avatar} name={shortName(state.people[friends[0].userId].name)} note={note(friends[0].completedDays)} />
      </div>
      {more > 0 && <p className="mt-3 text-center text-sm text-[var(--muted)]">ومعاكم {count(more, 'صاحب كمان', 'اتنين كمان من أصحابك', 'كمان من أصحابك', 'كمان من أصحابك')}</p>}
    </section>
  );
};

/** For someone already inside who opened a friend's link. */
export const FriendOffer: React.FC<ArenaContext & { code: string }> = ({ code, busy, run }) => {
  const [link, setLink] = useState<FriendLink | null>(null);
  useEffect(() => {
    if (code) arenaApi.inviteFrom(code).then(setLink, e => console.warn('Link not checked:', e));
  }, [code]);
  if (link?.kind !== 'FRIEND' || link.mine || link.known) return null;
  const name = shortName(link.name);
  if (link.full) return <p role="status" className="arena-panel text-[15px]">دعوات {name} كملت، فمش هينفع تبقوا أصحاب من اللينك ده. ابعتله لينكك إنت.</p>;
  return (
    <section className="arena-panel flex items-center gap-3">
      <Runner avatar={link.avatar} size={52} />
      <p className="flex-1 min-w-0 font-bold break-words">{name} بعتلك دعوة</p>
      <button type="button" disabled={busy} onClick={() => void run(() => arenaApi.befriend(code)).then(done => done && setLink(null))} className="arena-btn arena-btn-main shrink-0 !px-4">
        نبقى أصحاب
      </button>
    </section>
  );
};
