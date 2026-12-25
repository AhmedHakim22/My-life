import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, Layers, Link2, ListTree, Minus, Plus, Search, Settings2, ShieldCheck, Users } from 'lucide-react';
import { arenaApi, type AdminState, type ArenaRules } from './api';
import { challengePhase, daysBetween } from './compliance';
import { hasContact } from './contact';
import { Runner } from './Runner';
import { shortDate, tierOf, TIERS } from './tiers';
import { count, describeTiming, type ArenaContext } from './ui';

export type AdminPage = 'HOME' | 'PEOPLE' | 'RULES';

const people = (n: number): string => (n === 0 ? 'محدش' : count(n, 'شخص واحد', 'شخصين', 'أشخاص', 'شخص'));

const Header: React.FC<{ title: string; note: string; onBack: () => void }> = ({ title, note, onBack }) => (
  <header className="flex items-center gap-3">
    <button type="button" onClick={onBack} aria-label="ارجع" className="arena-round shrink-0"><ArrowRight className="w-6 h-6" /></button>
    <div className="min-w-0">
      <h1 className="arena-title text-[26px]">{title}</h1>
      <p className="text-[15px] text-[var(--muted)]">{note}</p>
    </div>
  </header>
);

/** People active on each of the last 14 days. Tap a bar to read it. */
const DaysChart: React.FC<{ days: AdminState['days']; today: string }> = ({ days, today }) => {
  const [picked, setPicked] = useState(days.length - 1);
  const top = Math.max(1, ...days.map(d => d.people));
  const name = (day: string) => {
    const ago = daysBetween(day, today);
    return ago === 0 ? 'النهارده' : ago === 1 ? 'امبارح' : shortDate(day);
  };
  return (
    <section className="arena-panel">
      <h2 className="font-bold">خلّصوا مهمة واحدة على الأقل</h2>
      <p aria-live="polite" className="mt-0.5 text-[15px] text-[var(--muted)]">{name(days[picked].day)}: {people(days[picked].people)}</p>
      <div className="mt-3.5 h-[120px] flex items-end border-b border-[var(--line)]">
        {days.map((d, i) => (
          <button
            key={d.day}
            type="button"
            aria-label={`${name(d.day)}: ${people(d.people)}`}
            aria-pressed={i === picked}
            onClick={() => setPicked(i)}
            onPointerEnter={() => setPicked(i)}
            className="flex-1 min-w-0 h-full px-[3px] flex items-end cursor-pointer"
          >
            <span className={`block w-full rounded-t-[4px] ${i === picked ? 'bg-[var(--accent)]' : 'bg-[var(--miss)]'}`} style={{ height: d.people ? `${Math.max(4, (d.people / top) * 94)}%` : 2 }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[13px] text-[var(--muted)]"><span>{shortDate(days[0].day)}</span><span>النهارده</span></div>
    </section>
  );
};

const Home: React.FC<ArenaContext & { admin: AdminState; onBack: () => void; onPage: (page: AdminPage) => void; onProposals: () => void; onSeries: () => void; onKit: () => void; onInvite: () => void; onOpen: (id: string) => void }> = ({
  admin, state, busy, run, onBack, onPage, onProposals, onSeries, onKit, onInvite, onOpen
}) => {
  const waiting = state.challenges.filter(c => c.status === 'PENDING').length;
  const running = state.challenges.filter(c => c.status === 'APPROVED' && challengePhase(c, state) !== 'ENDED').sort((a, b) => b.peopleCount - a.peopleCount);
  const tiles = [
    { icon: Users, title: 'الناس', note: `${admin.people.length} من 300`, go: () => onPage('PEOPLE') },
    { icon: Settings2, title: 'القواعد والحدود', note: 'المدد وعدد المهام', go: () => onPage('RULES') },
    { icon: Layers, title: 'طقم جديد', note: '3 تحديات بتكمّل بعض', go: onKit },
    { icon: ListTree, title: 'سلسلة جديدة', note: 'خطوة ورا خطوة', go: onSeries },
    { icon: Link2, title: 'لينك البداية', note: 'لأول ناس بس، من غير دعوة من صاحب', go: onInvite }
  ];
  return (
    <>
      <Header title="إدارة مِرماح" note="الصفحة دي بتظهرلك إنت بس" onBack={onBack} />
      <section className="arena-panel !p-5">
        <p className="text-[15px] text-[var(--muted)]">فتحوا النهارده</p>
        <p className="arena-title text-[52px] !leading-tight">{admin.openedToday}</p>
        <dl className="mt-3.5 pt-3.5 border-t border-[var(--line)] grid grid-cols-3 gap-2">
          {[[admin.people.length, 'كل المشتركين'], [admin.openedThisWeek, 'فتحوا آخر 7 أيام'], [admin.newThisWeek, 'جداد آخر 7 أيام']].map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="text-[13px] text-[var(--muted)]">{label}</dt>
              <dd className="arena-title text-[22px]">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {waiting > 0 && (
        <button type="button" onClick={onProposals} className="w-full rounded-[22px] p-4 bg-[var(--accent)] text-[var(--on)] flex items-center gap-3 text-start cursor-pointer">
          <span className="flex-1">
            <span className="block arena-title text-lg">{count(waiting, 'اقتراح مستنيك', 'اقتراحين مستنيينك', 'اقتراحات مستنياك', 'اقتراح مستنيك')}</span>
            <span className="block text-[15px]">وافق، أو عدّل، أو ارفض</span>
          </span>
          <ChevronLeft className="w-6 h-6" aria-hidden="true" />
        </button>
      )}
      <DaysChart days={admin.days} today={state.today} />
      {admin.bringing.people > 0 && (
        <section className="arena-panel">
          <h2 className="font-bold">جابوا صاحبهم في أول يومين</h2>
          <p className="mt-0.5 text-[15px] text-[var(--muted)]">{admin.bringing.brought} من {people(admin.bringing.people)}</p>
          <span className="mt-3 block h-2 rounded-full overflow-hidden bg-[var(--raise)]" aria-hidden="true">
            <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${(admin.bringing.brought / admin.bringing.people) * 100}%` }} />
          </span>
        </section>
      )}
      <section className="arena-panel">
        <h2 className="font-bold">التحديات الشغّالة</h2>
        {running.length === 0 && <p className="mt-2 text-[15px] text-[var(--muted)]">لسه مفيش. نزّل أول تحدي من صفحة التحديات.</p>}
        <ul className="mt-1 divide-y divide-[var(--line)]">
          {running.map(c => {
            const percent = admin.staying[c.id];
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c.id)} className="w-full py-3.5 space-y-2 text-start cursor-pointer">
                  <span className="flex justify-between gap-3">
                    <span className="font-bold min-w-0 break-words">{c.title}</span>
                    <span className="shrink-0 text-sm text-[var(--muted)]">{tierOf(c.durationDays).name}، {people(c.peopleCount)}</span>
                  </span>
                  {percent !== undefined && (
                    <span className="block h-2 rounded-full overflow-hidden bg-[var(--raise)]" aria-hidden="true">
                      <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${percent}%` }} />
                    </span>
                  )}
                  <span className="block text-sm">
                    {percent !== undefined ? `${percent}% لسه مكمّلين` : c.isWorship ? 'عبادة، فمفيش أرقام غير العدد' : describeTiming(c, state)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {Object.keys(admin.staying).length > 0 && <p className="pt-2 text-[13px] text-[var(--muted)]">مكمّل يعني لسه في التحدي وخلّص مهمة في آخر 3 أيام.</p>}
      </section>
      <div className="grid grid-cols-2 gap-2.5">
        {tiles.map(({ icon: Icon, title, note, go }) => (
          <button key={title} type="button" onClick={go} className="arena-panel min-h-[104px] last:odd:col-span-2 flex flex-col justify-between gap-2.5 text-start cursor-pointer">
            <Icon className="w-6 h-6 text-[var(--accent)]" aria-hidden="true" />
            <span>
              <span className="block font-bold">{title}</span>
              <span className="block text-[13px] text-[var(--muted)]">{note}</span>
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (window.confirm('تغيّر لينك البداية؟ اللينك القديم هيقف، واللي جوه هيفضلوا جوه.')) void run(arenaApi.newCode);
        }}
        className="mx-auto block min-h-[44px] px-4 text-[15px] font-semibold underline underline-offset-4 cursor-pointer"
      >
        غيّر لينك البداية
      </button>
    </>
  );
};

const SEEN: Record<AdminState['people'][number]['seen'], string> = {
  TODAY: 'فتح النهارده',
  WEEK: 'فتح الأسبوع ده',
  MONTH: 'غايب من أكتر من أسبوع',
  AWAY: 'غايب من أكتر من شهر',
  UNKNOWN: 'لسه مافتحش بعد التحديث'
};
const FILTERS = [
  { id: 'ALL', label: 'الكل', keep: () => true },
  { id: 'ACTIVE', label: 'نشطين', keep: (p: AdminState['people'][number]) => p.seen === 'TODAY' || p.seen === 'WEEK' },
  { id: 'AWAY', label: 'غايبين', keep: (p: AdminState['people'][number]) => p.seen === 'MONTH' || p.seen === 'AWAY' },
  { id: 'NEW', label: 'جداد', keep: (p: AdminState['people'][number]) => p.isNew }
] as const;

const REASONS = ['كاتب رقم تليفون', 'كلام أو اسم مش لائق', 'بيضايق الناس'];

/** Removing someone: why, and whether the invite link still lets them back. */
const RemoveForm: React.FC<{ name: string; reason: string; busy: boolean; onRemove: (reason: string, canReturn: boolean) => void; onCancel: () => void }> = ({
  name, reason: first, busy, onRemove, onCancel
}) => {
  const [reason, setReason] = useState(first);
  const [canReturn, setCanReturn] = useState(false);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onRemove(reason.trim(), canReturn);
      }}
      className="pb-4 space-y-3"
    >
      <div className="flex flex-wrap gap-2">
        {REASONS.map(r => (
          <button
            key={r}
            type="button"
            aria-pressed={reason === r}
            onClick={() => setReason(r)}
            className={`min-h-[44px] px-3.5 rounded-full text-sm font-semibold cursor-pointer ${reason === r ? 'bg-[var(--accent)] text-[var(--on)]' : 'bg-[var(--raise)]'}`}
          >
            {r}
          </button>
        ))}
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">السبب، {name} هيقراه لما يفتح مِرماح</span>
        <input required maxLength={200} value={reason} onChange={e => setReason(e.target.value)} className="arena-input" />
      </label>
      <div role="group" aria-label="نوع الإيقاف" className="grid grid-cols-2 gap-2">
        {([[false, 'بلوك', 'ما يرجعش غير بإذنك'], [true, 'يخرج بس', 'يصلّح ويرجع باللينك']] as const).map(([value, label, note]) => (
          <button
            key={label}
            type="button"
            aria-pressed={canReturn === value}
            onClick={() => setCanReturn(value)}
            className={`min-h-[64px] px-2 rounded-[18px] bg-[var(--raise)] border-2 cursor-pointer ${canReturn === value ? 'border-[var(--accent)]' : 'border-transparent'}`}
          >
            <span className="block font-bold">{label}</span>
            <span className="block text-[13px] text-[var(--muted)]">{note}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="submit" disabled={busy} className="arena-btn bg-[var(--danger)] text-[var(--bg)]">{canReturn ? 'خرّجه' : 'اعمله بلوك'}</button>
        <button type="button" onClick={onCancel} className="arena-btn arena-btn-line">إلغاء</button>
      </div>
    </form>
  );
};

const People: React.FC<ArenaContext & { admin: AdminState; reload: () => void; onBack: () => void }> = ({ admin, state, busy, run, reload, onBack }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('ALL');
  const [removing, setRemoving] = useState<string | null>(null);
  const { keep } = FILTERS.find(f => f.id === filter)!;
  const shown = admin.people.filter(p => state.people[p.id] && keep(p) && state.people[p.id].name.includes(query.trim()));
  return (
    <>
      <Header title="الناس" note={`${admin.people.length} من 300`} onBack={onBack} />
      <label className="relative block">
        <Search className="absolute top-4 start-4 w-[22px] h-[22px] text-[var(--muted)]" aria-hidden="true" />
        <input type="search" aria-label="دوّر على اسم" placeholder="دوّر على اسم" value={query} onChange={e => setQuery(e.target.value)} className="arena-input !ps-12" />
      </label>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(f => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-[44px] px-3.5 rounded-full text-sm font-semibold cursor-pointer ${filter === f.id ? 'bg-[var(--accent)] text-[var(--on)]' : 'bg-[var(--panel)]'}`}
          >
            {f.label} {admin.people.filter(f.keep).length}
          </button>
        ))}
      </div>
      <ul className="arena-panel !py-1 divide-y divide-[var(--line)]">
        {shown.map(({ id, seen, challenges, invitedBy }) => (
          <li key={id}>
           <div className="min-h-[72px] py-2 flex items-center gap-3">
            <Runner avatar={state.people[id].avatar} days={state.people[id].days} size={48} />
            <div className="flex-1 min-w-0">
              <p className="font-bold break-words">{state.people[id].name}</p>
              {hasContact(state.people[id].name) && <p className="text-sm font-bold text-[var(--danger)]">اسمه فيه رقم أو لينك</p>}
              <p className="text-sm text-[var(--muted)]">{SEEN[seen]}، {challenges === 0 ? 'مش في تحدي' : `في ${count(challenges, 'تحدي واحد', 'تحديين', 'تحديات', 'تحدي')}`}</p>
              {id !== state.me && <p className="text-sm text-[var(--muted)] break-words">{invitedBy ? `عن طريق ${invitedBy}` : 'دخل بلينك البداية'}</p>}
            </div>
            {id !== state.me && (
              <button
                type="button"
                disabled={busy}
                aria-expanded={removing === id}
                onClick={() => setRemoving(removing === id ? null : id)}
                className="min-h-[44px] px-2 text-sm font-bold text-[var(--danger)] cursor-pointer"
              >
                وقّفه
              </button>
            )}
           </div>
           {removing === id && (
             <RemoveForm
               name={state.people[id].name}
               reason={hasContact(state.people[id].name) ? REASONS[0] : ''}
               busy={busy}
               onCancel={() => setRemoving(null)}
               onRemove={(reason, canReturn) =>
                 void run(() => arenaApi.block(id, reason, canReturn)).then(done => {
                   if (!done) return;
                   setRemoving(null);
                   reload();
                 })
               }
             />
           )}
          </li>
        ))}
        {shown.length === 0 && <li className="py-4 text-[15px] text-[var(--muted)]">مفيش حد هنا.</li>}
      </ul>
      {admin.removed.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">وقّفتهم</h2>
          <ul className="arena-panel !py-1 divide-y divide-[var(--line)]">
            {admin.removed.map(person => (
              <li key={person.id} className="min-h-[60px] flex items-center gap-3">
                <Runner avatar={person.avatar} size={36} />
                <span className="flex-1 min-w-0 py-2">
                  <span className="block break-words">{person.name}</span>
                  <span className="block text-sm text-[var(--muted)] break-words">{person.canReturn ? 'خرج، ويقدر يرجع' : 'بلوك'}{person.reason && `: ${person.reason}`}</span>
                </span>
                <button type="button" disabled={busy} onClick={() => void run(() => arenaApi.unblock(person.id)).then(reload)} className="min-h-[44px] px-2 text-sm font-bold cursor-pointer">رجّعه</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="arena-panel flex gap-3 text-[15px] leading-relaxed">
        <ShieldCheck className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <div>
          <h2 className="font-bold">خصوصية الناس</h2>
          <p className="mt-0.5 text-[var(--muted)]">هنا الاسم اللي اختاره كل واحد وشخصيته، ومين عزمه، وآخر مرة فتح بالتقريب. مفيش إيميل، ولا مهام خاصة، ولا تحديات العبادة اللي داخلها، ولا الساعة اللي فتح فيها.</p>
        </div>
      </section>
    </>
  );
};

const Rules: React.FC<ArenaContext & { onBack: () => void }> = ({ state, busy, run, onBack }) => {
  const [rules, setRules] = useState<ArenaRules>(state.rules);
  const [invites, setInvites] = useState(state.inviteLimit);
  const [saved, setSaved] = useState(false);
  const total = TIERS.reduce((sum, t) => sum + rules[t.id].slots * rules[t.id].tasks, 0);
  const changed = invites !== state.inviteLimit || JSON.stringify(TIERS.map(t => [rules[t.id].slots, rules[t.id].tasks])) !== JSON.stringify(TIERS.map(t => [state.rules[t.id].slots, state.rules[t.id].tasks]));
  return (
    <>
      <Header title="القواعد والحدود" note="التغيير مش بيخرّج حد من تحدي هو فيه" onBack={onBack} />
      {TIERS.map(t => (
        <section key={t.id} className="arena-panel space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="arena-title text-xl">{t.name}</h2>
            <span className="text-sm text-[var(--muted)]">{t.range}</span>
          </div>
          {([['slots', 'تحديات في نفس الوقت'], ['tasks', 'مهام في اليوم']] as const).map(([key, label]) => {
            const value = rules[t.id][key];
            const step = (by: number, name: string, icon: React.ReactNode) => (
              <button
                type="button"
                aria-label={`${name} ${label} في ${t.name}`}
                disabled={value + by < 1 || value + by > 5}
                onClick={() => {
                  setSaved(false);
                  setRules({ ...rules, [t.id]: { ...rules[t.id], [key]: value + by } });
                }}
                className="w-11 h-11 rounded-[14px] bg-[var(--raise)] grid place-items-center cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                {icon}
              </button>
            );
            return (
              <div key={key} className="flex items-center gap-2">
                <span className="flex-1 text-[15px]">{label}</span>
                {step(-1, 'قلّل', <Minus className="w-5 h-5" />)}
                <span className="w-8 text-center text-xl font-extrabold">{value}</span>
                {step(1, 'زوّد', <Plus className="w-5 h-5" />)}
              </div>
            );
          })}
        </section>
      ))}
      <section className="arena-panel">
        <h2 className="arena-title text-xl">الدعوات</h2>
        <div className="mt-3 flex items-center gap-2">
          <span className="flex-1 text-[15px]">دعوات كل واحد</span>
          {([[-1, 'قلّل', Minus], [1, 'زوّد', Plus]] as const).map(([by, name, Icon]) => (
            <React.Fragment key={by}>
              {by === 1 && <span className="w-8 text-center text-xl font-extrabold">{invites}</span>}
              <button
                type="button"
                aria-label={`${name} دعوات كل واحد`}
                disabled={invites + by < 1 || invites + by > 50}
                onClick={() => {
                  setSaved(false);
                  setInvites(invites + by);
                }}
                className="w-11 h-11 rounded-[14px] bg-[var(--raise)] grid place-items-center cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                <Icon className="w-5 h-5" />
              </button>
            </React.Fragment>
          ))}
        </div>
        <p className="mt-3 text-sm text-[var(--muted)]">دعواتك إنت من غير عدد. ولو قلّلت الرقم، اللي دخلوا هيفضلوا.</p>
      </section>
      <p className="text-[15px] leading-relaxed text-[var(--muted)]">بالقواعد دي، أكتر واحد مشغول عنده {count(total, 'مهمة واحدة', 'مهمتين', 'مهام', 'مهمة')} في اليوم. الروتين الكامل بره الحد ده. والنقط بتتحسب على أحسن 3 تحديات في اليوم.</p>
      <button type="button" disabled={busy || !changed} onClick={() => void run(async () => {
        await arenaApi.setRules(rules);
        await arenaApi.setInviteLimit(invites);
      }).then(setSaved)} className="arena-btn arena-btn-main w-full">
        {saved && !changed ? 'اتحفظت' : 'احفظ القواعد'}
      </button>
    </>
  );
};

/** Owner only. The server refuses everyone else, so hiding these pages is not the protection. */
export const AdminScreens: React.FC<ArenaContext & {
  page: AdminPage;
  onPage: (page: AdminPage) => void;
  onLeave: () => void;
  onProposals: () => void;
  onSeries: () => void;
  onKit: () => void;
  onInvite: () => void;
  onOpen: (id: string) => void;
}> = ({ page, onPage, onLeave, onProposals, onSeries, onKit, onInvite, onOpen, ...context }) => {
  const [admin, setAdmin] = useState<AdminState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = () => {
    setProblem(null);
    arenaApi.admin().then(setAdmin, (e: Error) => setProblem(e.message));
  };
  useEffect(load, []);

  if (page === 'RULES') return <Rules {...context} onBack={() => onPage('HOME')} />;
  if (!admin) {
    return (
      <>
        <Header title="إدارة مِرماح" note={problem ?? 'جاري التحميل...'} onBack={onLeave} />
        {problem && <button type="button" onClick={load} className="arena-btn arena-btn-main w-full">جرّب تاني</button>}
      </>
    );
  }
  return page === 'PEOPLE' ? (
    <People {...context} admin={admin} reload={load} onBack={() => onPage('HOME')} />
  ) : (
    <Home {...context} admin={admin} onBack={onLeave} onPage={onPage} onProposals={onProposals} onSeries={onSeries} onKit={onKit} onInvite={onInvite} onOpen={onOpen} />
  );
};
