import React, { useEffect, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { arenaApi, entryLink, type ArenaChallenge, type FriendLink } from './api';
import { challengePhase } from './compliance';
import { CopyButton } from './CopyLine';
import { shortName } from './names';
import { Runner } from './Runner';
import { groupOf } from './tiers';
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

const FACES = 5;

/** The people of a challenge in one line, for a list of challenges. */
export const Faces: React.FC<Pick<ArenaContext, 'state'> & { challenge: ArenaChallenge }> = ({ state, challenge }) => {
  const me = challenge.participants.find(p => p.userId === state.me);
  if (!me || me.waiting || challenge.isWorship) return null;
  const everyone = [me, ...groupOf(challenge, state)];
  if (everyone.length < 2) return null;
  return (
    <span className="mt-2.5 flex items-center gap-2.5">
      <span className="flex -space-x-2" aria-hidden="true">
        {everyone.slice(0, FACES).map(p => (
          <span key={p.userId} className="rounded-full border-2 border-[var(--panel)]"><Runner avatar={state.people[p.userId].avatar} size={30} /></span>
        ))}
      </span>
      <span className="text-sm font-semibold">{count(everyone.length, '', 'إنتوا الاتنين', 'أشخاص', 'شخص')}</span>
    </span>
  );
};

const SHOWN = 9;

/** Everyone in the challenge, whoever invited them. No order of rank here, so nobody is shown as last. */
const Group: React.FC<Pick<ArenaContext, 'state'> & { challenge: ArenaChallenge; others: ArenaChallenge['participants'] }> = ({ state, challenge, others }) => {
  const [all, setAll] = useState(false);
  const me = challenge.participants.find(p => p.userId === state.me)!;
  const everyone = [me, ...others];
  const shown = all ? everyone : everyone.slice(0, SHOWN);
  return (
    <section className="arena-panel space-y-4" aria-labelledby="arena-group">
      <h2 id="arena-group" className="arena-title text-xl">كلنا في التحدي ({everyone.length})</h2>
      <ul className="grid grid-cols-3 gap-x-2 gap-y-4">
        {shown.map(p => {
          const person = state.people[p.userId];
          return (
            <li key={p.userId} className="min-w-0 flex flex-col items-center text-center">
              <Runner avatar={person.avatar} days={person.days} size={64} />
              <span className="mt-2 max-w-full text-[15px] font-bold leading-snug break-words">{p === me ? 'إنت' : shortName(person.name)}</span>
              {p.completedDays.includes(state.today) && (
                <span className="mt-0.5 flex items-center gap-1 text-[13px] text-[var(--accent)]"><Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />خلّص النهارده</span>
              )}
            </li>
          );
        })}
      </ul>
      {everyone.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="arena-btn arena-btn-line w-full">شوف الباقي ({everyone.length - shown.length})</button>
      )}
    </section>
  );
};

/** You and the other person facing each other, the whole group when there are more, or an empty place while you wait. */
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
  const others = groupOf(challenge, state);
  if (others.length === 0) {
    return <p className="arena-panel text-[15px] leading-relaxed">مفيش حد معاك هنا دلوقتي. كمّل عادي، أيامك ونقاطك زي ما هي.</p>;
  }
  if (others.length > 1) return <Group state={state} challenge={challenge} others={others} />;
  const [other] = others;
  const isRunning = challengePhase(challenge, state) === 'RUNNING';
  const note = (days: string[], done: string) => (isRunning ? (days.includes(state.today) ? done : 'لسه النهارده') : undefined);
  return (
    <section className="arena-panel" aria-label="إنت واللي معاك">
      <div className="flex items-start">
        <Rider avatar={mine.avatar} name="إنت" note={note(me.completedDays, 'خلّصت النهارده')} />
        <Rider avatar={state.people[other.userId].avatar} name={shortName(state.people[other.userId].name)} note={note(other.completedDays, 'خلّص النهارده')} />
      </div>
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
