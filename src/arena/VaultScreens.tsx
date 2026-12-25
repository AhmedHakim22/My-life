import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, Download, Loader2, Lock, Phone, Plus, Trash2 } from 'lucide-react';
import { CopyButton } from './CopyLine';
import { buildPrompt, TOPICS, type Topic } from './prompts';
import { shortDate } from './tiers';
import { Field } from './ui';
import {
  changePin, cleanPin, createVault, isEasyPin, makeBackup, markBackedUp, MIN_BACKUP_PASSWORD, PIN_LENGTH, readBackup, saveVault, unlockVault,
  vaultInfo, VaultError, wipeVault, type Note, type OpenVault, type PromptWork, type VaultData
} from './vault';

export type VaultPage = { at: 'HOME' | 'BACKUP' | 'PIN' } | { at: 'NOTE' | 'PROMPT'; id: string };

/** Long enough to copy a prompt, ask an AI and come back. */
const AWAY_MS = 2 * 60_000;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const dayOf = (time: number) => shortDate(new Date(time).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }));

const explain = (e: unknown): string => {
  if (!(e instanceof VaultError)) {
    console.warn('Vault:', e);
    return 'المتصفح مش سامح بالحفظ على الجهاز. لو فاتح صفحة خفية، افتح مِرماح من المتصفح العادي.';
  }
  switch (e.problem) {
    case 'WRONG': return 'مش مظبوط. جرّب تاني.';
    case 'WAIT': return 'محاولات كتير غلط.';
    case 'CHANGED': return 'الخزنة اتغيّرت من صفحة تانية مفتوحة. انسخ آخر حاجة كتبتها، واقفل الخزنة وافتحها تاني.';
    case 'BAD_FILE': return 'الملف ده مش نسخة من خزنة مِرماح.';
  }
};

const Head: React.FC<{ title: string; onBack: () => void; children?: React.ReactNode }> = ({ title, onBack, children }) => (
  <header className="flex items-center gap-3">
    <button type="button" onClick={onBack} aria-label="ارجع" className="arena-round shrink-0"><ArrowRight className="w-6 h-6" /></button>
    <h1 className="flex-1 min-w-0 arena-title text-[24px] break-words">{title}</h1>
    {children}
  </header>
);

/** Six dots over one plain field, so no password manager offers to keep the PIN. */
const PinField: React.FC<{ label: string; value: string; onChange: (pin: string) => void; disabled?: boolean; autoFocus?: boolean }> = ({ label, value, onChange, ...rest }) => (
  <label className="block">
    <span className="block mb-3 text-center text-[15px] font-semibold">{label}</span>
    <span dir="ltr" className="relative flex justify-center gap-2 rounded-[18px] focus-within:outline-3 focus-within:outline-offset-4 focus-within:outline-[var(--text)]">
      {Array.from({ length: PIN_LENGTH }, (_, i) => (
        <span key={i} aria-hidden="true" className={`flex-1 max-w-12 h-14 rounded-[16px] bg-[var(--raise)] border-2 grid place-items-center ${i === value.length ? 'border-[var(--accent)]' : 'border-transparent'}`}>
          {i < value.length && <span className="w-3.5 h-3.5 rounded-full bg-[var(--text)]" />}
        </span>
      ))}
      <input
        {...rest}
        aria-label={label}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={e => onChange(cleanPin(e.target.value))}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base"
      />
    </span>
  </label>
);

const Problem: React.FC<{ text: string | null }> = ({ text }) => (text ? <p role="alert" className="text-center text-[15px] font-bold text-[var(--danger)]">{text}</p> : null);

/** Asks for a new PIN twice. */
const NewPin: React.FC<{ label: string; button: string; onPin: (pin: string) => Promise<void> }> = ({ label, button, onPin }) => {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const easy = pin.length === PIN_LENGTH && isEasyPin(pin);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (pin !== again) {
          setAgain('');
          return setProblem('الرقمين مش زي بعض. اكتب التاني من جديد.');
        }
        setBusy(true);
        setProblem(null);
        onPin(pin).catch(error => {
          setBusy(false);
          setProblem(explain(error));
        });
      }}
      className="space-y-6"
    >
      <PinField label={label} value={pin} onChange={value => { setPin(value); setAgain(''); setProblem(null); }} />
      {easy && <Problem text="ده أول رقم أي حد هيجرّبه. اختار غيره." />}
      {pin.length === PIN_LENGTH && !easy && <PinField label="اكتبه تاني" value={again} onChange={value => { setAgain(value); setProblem(null); }} autoFocus />}
      <Problem text={problem} />
      <button type="submit" disabled={busy || easy || again.length < PIN_LENGTH} className="arena-btn arena-btn-main w-full">
        {busy && <Loader2 className="w-5 h-5 animate-spin" />}
        <span>{button}</span>
      </button>
    </form>
  );
};

/** Asks for the current PIN first, so whoever picks up a phone with an open vault cannot lock its owner out. */
const ChangePin: React.FC<{ user: string; onPin: (pin: string) => Promise<void> }> = ({ user, onPin }) => {
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState(false);
  if (known) return <NewPin label="الرقم السري الجديد" button="غيّره" onPin={onPin} />;
  return (
    <div className="space-y-6">
      <PinField
        label={busy ? 'لحظة...' : 'اكتب الرقم السري الحالي'}
        value={pin}
        disabled={busy}
        autoFocus
        onChange={value => {
          setPin(value);
          setProblem(null);
          if (value.length < PIN_LENGTH) return;
          setBusy(true);
          unlockVault(user, value).then(() => setKnown(true), error => {
            setBusy(false);
            setPin('');
            setProblem(error instanceof VaultError && error.problem === 'WAIT' ? 'محاولات كتير غلط. استنى شوية وجرّب تاني.' : explain(error));
          });
        }}
      />
      <Problem text={problem} />
    </div>
  );
};

/** Opens a backup file and puts it in a new vault. */
const Restore: React.FC<{ onData: (data: VaultData) => void }> = ({ onData }) => {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        setBusy(true);
        setProblem(null);
        file!.text().then(text => readBackup(text, password)).then(onData, error => {
          setBusy(false);
          setProblem(explain(error));
        });
      }}
      className="arena-panel space-y-5"
    >
      <Field label="ملف النسخة">
        <input type="file" required accept=".mermah,.json,application/json" onChange={e => setFile(e.target.files?.[0] ?? null)} className="w-full min-h-[44px] text-[15px]" />
      </Field>
      <Field label="كلمة سر النسخة">
        <input type="password" dir="ltr" required autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} className="arena-input" />
      </Field>
      <Problem text={problem} />
      <button type="submit" disabled={busy || !file} className="arena-btn arena-btn-main w-full">
        {busy && <Loader2 className="w-5 h-5 animate-spin" />}
        <span>افتح النسخة</span>
      </button>
    </form>
  );
};

const Setup: React.FC<{ user: string; onOpen: (vault: OpenVault, data: VaultData) => void }> = ({ user, onOpen }) => {
  const [step, setStep] = useState<'ABOUT' | 'PIN' | 'RESTORE'>('ABOUT');
  const [restored, setRestored] = useState<VaultData>();
  if (step === 'RESTORE') return <Restore onData={data => { setRestored(data); setStep('PIN'); }} />;
  if (step === 'PIN') {
    return (
      <section className="arena-panel !py-6">
        <NewPin
          label={restored ? 'النسخة اتفتحت. اختار رقم سري جديد' : 'اختار رقم سري من 6 أرقام'}
          button="اقفل عليها"
          onPin={async pin => {
            const data = restored ?? { notes: [], prompts: {} };
            onOpen(await createVault(user, pin, data), data);
          }}
        />
      </section>
    );
  }
  return (
    <>
      <section className="arena-panel space-y-4">
        <Lock className="w-10 h-10 text-[var(--accent)]" aria-hidden="true" />
        <p className="arena-title text-xl">مكان تكتب فيه أي حاجة، وما حدش يقراها غيرك</p>
        <ul className="space-y-2.5 list-disc ps-5 text-[15px] leading-relaxed">
          <li>كلامك متشفّر ومحفوظ على جهازك بس. مش بيتبعت لينا، ومحدش غيرك يقدر يشوفه.</li>
          <li><b>لو نسيت الرقم السري، ما فيش حد يقدر يرجّعه.</b> هتمسح الخزنة وتعمل واحدة جديدة.</li>
          <li>لو الموبايل ضاع أو المتصفح اتمسح، الخزنة هتروح. النسخة الاحتياطية هي اللي بترجّعها.</li>
        </ul>
      </section>
      {isApple && !isInstalled() && (
        <p className="rounded-[18px] p-4 bg-[var(--raise)] text-[15px] leading-relaxed">
          <b>قبل ما تبدأ على الآيفون:</b> دوس مشاركة، وبعدها «إضافة إلى الشاشة الرئيسية»، وافتح مِرماح من هناك. سفاري ممكن يمسح الخزنة لو غبت أسبوع.
        </p>
      )}
      <button type="button" onClick={() => setStep('PIN')} className="arena-btn arena-btn-main w-full">اعمل خزنتي</button>
      <button type="button" onClick={() => setStep('RESTORE')} className="arena-btn arena-btn-line w-full">عندي نسخة احتياطية</button>
    </>
  );
};

const Locked: React.FC<{ user: string; until: number; onOpen: (vault: OpenVault, data: VaultData) => void; onWiped: () => void }> = ({ user, until: first, onOpen, onWiped }) => {
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(first);
  const [now, setNow] = useState(Date.now);
  const [forgot, setForgot] = useState(false);
  const [word, setWord] = useState('');
  const wait = Math.max(0, Math.ceil((until - now) / 1000));

  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [until]);

  const enter = (value: string) => {
    setPin(value);
    setProblem(null);
    if (value.length < PIN_LENGTH) return;
    setBusy(true);
    unlockVault(user, value).then(
      ({ vault, data }) => onOpen(vault, data),
      error => {
        setBusy(false);
        setPin('');
        setProblem(explain(error));
        if (error instanceof VaultError && error.until) {
          setNow(Date.now());
          setUntil(error.until);
        }
      }
    );
  };

  return (
    <>
      <section className="arena-panel !py-7 space-y-6">
        <Lock className="mx-auto w-10 h-10 text-[var(--accent)]" aria-hidden="true" />
        <PinField label={busy ? 'لحظة...' : 'اكتب الرقم السري'} value={pin} onChange={enter} disabled={busy || wait > 0} autoFocus />
        <Problem text={problem} />
        {wait > 0 && <p role="status" className="text-center text-[15px]">جرّب تاني بعد <b dir="ltr">{Math.floor(wait / 60)}:{String(wait % 60).padStart(2, '0')}</b></p>}
      </section>
      {forgot ? (
        <form
          onSubmit={e => {
            e.preventDefault();
            wipeVault(user).then(onWiped, error => setProblem(explain(error)));
          }}
          className="arena-panel space-y-4"
        >
          <h2 className="arena-title text-xl">امسح الخزنة وابدأ من جديد</h2>
          <p className="text-[15px] leading-relaxed">كل اللي جواها هيتمسح ومش هيرجع. لو معاك نسخة احتياطية، هتقدر تفتحها بعد المسح.</p>
          <Field label="اكتب كلمة: امسح">
            <input value={word} onChange={e => setWord(e.target.value)} autoComplete="off" className="arena-input" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <button type="submit" disabled={word.trim() !== 'امسح'} className="arena-btn bg-[var(--danger)] text-[var(--bg)]">امسحها</button>
            <button type="button" onClick={() => setForgot(false)} className="arena-btn arena-btn-line">إلغاء</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setForgot(true)} className="mx-auto block min-h-[44px] px-4 text-[15px] font-semibold text-[var(--muted)] underline underline-offset-4 cursor-pointer">نسيت الرقم السري</button>
      )}
    </>
  );
};

const Helpline = () => (
  <a href="tel:16000" className="arena-panel flex items-center gap-3.5">
    <Phone className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
    <span className="text-[15px] leading-relaxed">لو حد بيأذيك أو مخوّفك، احكي لحد كبير تثق فيه. أو كلّم خط نجدة الطفل <b>16000</b>، شغّال 24 ساعة.</span>
  </a>
);

const Home: React.FC<{ data: VaultData; backedUpAt: number | null; onPage: (page: VaultPage) => void }> = ({ data, backedUpAt, onPage }) => {
  const notes = [...data.notes].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <>
      <section className="space-y-3">
        <div>
          <h2 className="arena-title text-xl">اسأل نفسك</h2>
          <p className="text-[15px] leading-relaxed text-[var(--muted)]">7 أسئلة، وبعدها يطلعلك برومبت على مقاسك لأي AI بتستخدمه.</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {TOPICS.map(topic => {
            const work = data.prompts[topic.id];
            const isAnswered = work && topic.questions.every((_, i) => work.answers[i] !== undefined);
            return (
              <button key={topic.id} type="button" onClick={() => onPage({ at: 'PROMPT', id: topic.id })} className="arena-panel min-h-[128px] flex flex-col items-start gap-2 text-start cursor-pointer">
                <span className="text-2xl" aria-hidden="true">{topic.icon}</span>
                <span>
                  <span className="block font-bold">{topic.title}</span>
                  <span className="block mt-0.5 text-[13px] leading-snug text-[var(--muted)]">{work?.reply ? 'فيه رد محفوظ' : isAnswered ? 'البرومبت جاهز' : work ? 'كمّل إجاباتك' : topic.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="arena-title text-xl">ملاحظاتي</h2>
        <button type="button" onClick={() => onPage({ at: 'NOTE', id: crypto.randomUUID() })} className="arena-btn w-full border-[1.5px] border-dashed border-[var(--miss)] text-[var(--muted)]">
          <Plus className="w-5 h-5" aria-hidden="true" />
          <span>اكتب حاجة جديدة</span>
        </button>
        {notes.map(note => (
          <button key={note.id} type="button" onClick={() => onPage({ at: 'NOTE', id: note.id })} className="arena-panel w-full flex items-center gap-3 text-start cursor-pointer">
            <span className="flex-1 min-w-0">
              <span className="block font-semibold break-words line-clamp-2">{note.text.trim().split('\n')[0]}</span>
              <span className="block mt-0.5 text-[13px] text-[var(--muted)]">{dayOf(note.updatedAt)}</span>
            </span>
            <ChevronLeft className="w-5 h-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
          </button>
        ))}
      </section>
      <button type="button" onClick={() => onPage({ at: 'BACKUP' })} className="arena-panel w-full flex items-center gap-3.5 text-start cursor-pointer">
        <Download className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span className="flex-1">
          <span className="block font-bold">نسخة احتياطية</span>
          <span className="block text-sm text-[var(--muted)]">{backedUpAt ? `آخر نسخة ${dayOf(backedUpAt)}` : 'لسه ما عملتش نسخة'}</span>
        </span>
        <ChevronLeft className="w-5 h-5 text-[var(--muted)]" aria-hidden="true" />
      </button>
      <Helpline />
      <button type="button" onClick={() => onPage({ at: 'PIN' })} className="mx-auto block min-h-[44px] px-4 text-[15px] font-semibold text-[var(--muted)] underline underline-offset-4 cursor-pointer">غيّر الرقم السري</button>
    </>
  );
};

const NoteEditor: React.FC<{ note: Note | undefined; onChange: (text: string) => void; onDelete: () => void }> = ({ note, onChange, onDelete }) => (
  <>
    <textarea
      autoFocus={!note}
      aria-label="الملاحظة"
      maxLength={20000}
      value={note?.text ?? ''}
      onChange={e => onChange(e.target.value)}
      placeholder="اكتب براحتك. ما حدش هيقرا ده غيرك."
      className="arena-input !py-4 !min-h-[50vh] leading-loose resize-none"
    />
    <div className="flex items-center justify-between">
      <p className="text-sm text-[var(--muted)]">بتتحفظ وإنت بتكتب</p>
      {note && (
        <button type="button" onClick={() => window.confirm('تمسح الملاحظة دي؟ مش هترجع.') && onDelete()} className="min-h-[44px] flex items-center gap-2 text-sm font-bold text-[var(--danger)] cursor-pointer">
          <Trash2 className="w-5 h-5" aria-hidden="true" />
          <span>امسحها</span>
        </button>
      )}
    </div>
  </>
);

const APPS = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/', page: 'Data controls', off: 'Improve the model for everyone' },
  { name: 'Claude', url: 'https://claude.ai/', page: 'Privacy', off: 'Help improve Claude' },
  { name: 'Gemini', url: 'https://gemini.google.com/', page: 'Activity', off: 'Keep activity' }
];

/** One question on each screen, then the prompt, then a place for what the AI answered. */
const PromptPage: React.FC<{ topic: Topic; work: PromptWork | undefined; onChange: (work: PromptWork) => void; onRestart: () => void }> = ({ topic, work, onChange, onRestart }) => {
  const total = topic.questions.length;
  const answers = work?.answers ?? [];
  const [step, setStep] = useState(() => {
    const next = topic.questions.findIndex((_, i) => answers[i] === undefined);
    return next < 0 ? total : next;
  });
  const show = (next: number) => {
    setStep(next);
    window.scrollTo(0, 0);
  };
  const answer = (text: string) => onChange({ reply: work?.reply ?? '', answers: Array.from({ length: Math.max(answers.length, step + 1) }, (_, i) => (i === step ? text : answers[i] ?? '')) });

  if (step < total) {
    const text = answers[step] ?? '';
    return (
      <>
        <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step + 1} aria-label={`سؤال ${step + 1} من ${total}`}>
          {topic.questions.map((question, i) => <span key={question} className={`flex-1 h-2 rounded-full ${i <= step ? 'bg-[var(--accent)]' : 'bg-[var(--raise)]'}`} />)}
        </div>
        <form
          onSubmit={e => {
            e.preventDefault();
            // An empty answer counts as skipped, so the page does not come back to it.
            if (answers[step] === undefined) answer('');
            show(step + 1);
          }}
          className="space-y-4"
        >
          <label className="block space-y-4">
            <span className="block arena-title text-[22px]">{topic.questions[step]}</span>
            <textarea key={step} maxLength={1000} rows={5} value={text} onChange={e => answer(e.target.value)} placeholder="اكتب أول حاجة تيجي في بالك" className="arena-input !py-4 leading-relaxed resize-none" />
          </label>
          <button type="submit" disabled={step === 0 && !text.trim()} className="arena-btn arena-btn-main w-full">{step === total - 1 ? 'طلّع البرومبت' : text.trim() || step === 0 ? 'كمّل' : 'مش عارف، عدّيه'}</button>
          {step > 0 && <button type="button" onClick={() => show(step - 1)} className="mx-auto block min-h-[44px] px-4 font-semibold text-[var(--muted)] cursor-pointer">السؤال اللي قبله</button>}
        </form>
      </>
    );
  }

  const prompt = buildPrompt(topic, answers);
  return (
    <>
      <section className="arena-panel space-y-4">
        <div>
          <h2 className="arena-title text-xl">البرومبت بتاعك جاهز</h2>
          <p className="text-[15px] leading-relaxed text-[var(--muted)]">انسخه والصقه في أي AI. هيسألك سؤال ورا سؤال، ولما تكتب «خلاصة» هيلخّصلك اللي وصلتله.</p>
        </div>
        <details className="rounded-[18px] p-3.5 bg-[var(--raise)]">
          <summary className="min-h-[28px] text-[15px] font-bold cursor-pointer">أول مرة؟ اقفل التدريب على كلامك</summary>
          <p className="mt-2 text-sm leading-relaxed">عشان الـAI ما يتعلمش من اللي بتكتبه. من الإعدادات <bdi>(Settings)</bdi>:</p>
          <ul className="mt-2 space-y-2 text-sm leading-relaxed">
            {APPS.map(app => <li key={app.name}>في <b><bdi>{app.name}</bdi></b> ادخل <bdi>{app.page}</bdi>، واقفل <bdi>{app.off}</bdi>.</li>)}
          </ul>
          <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">الأسماء ممكن تتغيّر شوية. ChatGPT وGemini من 13 سنة، وClaude من 18.</p>
        </details>
        <CopyButton text={prompt} label="انسخ البرومبت" isMain />
        <div className="grid grid-cols-3 gap-2">
          {APPS.map(app => (
            <a key={app.name} href={app.url} target="_blank" rel="noopener noreferrer" className="arena-btn arena-btn-line !min-h-[46px] !px-1 !text-[15px]">{app.name}</a>
          ))}
        </div>
        <details>
          <summary className="min-h-[28px] text-[15px] font-bold cursor-pointer">شوف البرومبت</summary>
          <pre className="mt-2.5 max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-words font-[inherit] text-sm leading-relaxed select-text">{prompt}</pre>
        </details>
      </section>
      <label className="block space-y-2">
        <span className="block font-bold">الخلاصة اللي طلعتلك</span>
        <textarea maxLength={20000} rows={6} value={work?.reply ?? ''} onChange={e => onChange({ answers, reply: e.target.value })} placeholder="الصقها هنا، وهتفضل في خزنتك" className="arena-input !py-4 leading-relaxed" />
      </label>
      <button type="button" onClick={() => show(0)} className="arena-btn arena-btn-line w-full">غيّر إجاباتي</button>
      <button
        type="button"
        onClick={() => {
          if (!window.confirm(work?.reply.trim() ? 'تبدأ من الأول؟ إجاباتك هتتمسح، والخلاصة هتتنقل لملاحظاتك.' : 'تبدأ من الأول؟ إجاباتك هتتمسح.')) return;
          onRestart();
          show(0);
        }}
        className="mx-auto block min-h-[44px] px-4 text-[15px] font-semibold text-[var(--muted)] underline underline-offset-4 cursor-pointer"
      >
        ابدأ من الأول
      </button>
    </>
  );
};

const Backup: React.FC<{ user: string; data: VaultData; onDone: () => void }> = ({ user, data, onDone }) => {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const deliver = async (made: File) => {
    try {
      if (isApple && navigator.canShare?.({ files: [made] })) await navigator.share({ files: [made] });
      else {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(made);
        link.download = made.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      }
      await markBackedUp(user);
      onDone();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setProblem(explain(e));
    }
  };

  if (file) {
    return (
      <section className="arena-panel space-y-4">
        <h2 className="arena-title text-xl">النسخة جاهزة</h2>
        <p className="text-[15px] leading-relaxed">احفظها في الملفات، أو على كمبيوتر. ومن غير كلمة السر بتاعتها ما حدش يفتحها، ولا إنت.</p>
        <Problem text={problem} />
        <button type="button" onClick={() => void deliver(file)} className="arena-btn arena-btn-main w-full">
          <Download className="w-5 h-5" aria-hidden="true" />
          <span>احفظ الملف</span>
        </button>
      </section>
    );
  }
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (password !== again) return setProblem('الكلمتين مش زي بعض.');
        setBusy(true);
        setProblem(null);
        const day = new Date().toLocaleDateString('en-CA');
        makeBackup(data, password).then(
          text => setFile(new File([text], `mermah-${day}.json`, { type: 'application/json' })),
          error => {
            setBusy(false);
            setProblem(explain(error));
          }
        );
      }}
      className="arena-panel space-y-5"
    >
      <p className="text-[15px] leading-relaxed">النسخة ملف متشفّر بيتحفظ على جهازك. اختارله كلمة سر طويلة، غير الرقم السري، واكتبها في ورقة.</p>
      <Field label={`كلمة سر للنسخة، ${MIN_BACKUP_PASSWORD} حروف أو أكتر`}>
        <input type="password" dir="ltr" required minLength={MIN_BACKUP_PASSWORD} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} className="arena-input" />
      </Field>
      <Field label="اكتبها تاني">
        <input type="password" dir="ltr" required autoComplete="off" value={again} onChange={e => setAgain(e.target.value)} className="arena-input" />
      </Field>
      <Problem text={problem} />
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">
        {busy && <Loader2 className="w-5 h-5 animate-spin" />}
        <span>اعمل النسخة</span>
      </button>
    </form>
  );
};

/** The secret vault. Leaving these pages, or two minutes away from them, locks it. */
export const VaultScreens: React.FC<{ user: string; page: VaultPage; onPage: (page: VaultPage) => void; onLeave: () => void }> = ({ user, page, onPage, onLeave }) => {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof vaultInfo>>>();
  const [open, setOpen] = useState<{ vault: OpenVault; data: VaultData } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const look = useCallback(() => vaultInfo(user).then(setInfo, e => setProblem(explain(e))), [user]);
  const lock = useCallback(() => {
    void saving.current.then(() => {
      setOpen(null);
      void look();
    });
  }, [look]);
  useEffect(() => void look(), [look]);

  useEffect(() => {
    if (!open) return;
    let left = 0;
    let timer = 0;
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'hidden') {
        left = Date.now();
        timer = window.setTimeout(lock, AWAY_MS);
      } else if (left && Date.now() - left >= AWAY_MS) lock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open?.vault, lock]);

  const onOpen = (vault: OpenVault, data: VaultData) => {
    setProblem(null);
    setOpen({ vault, data });
    void look();
  };

  /** Shows the change at once and saves it after everything before it. */
  const update = (data: VaultData) => {
    if (!open) return;
    const { vault } = open;
    setOpen({ vault, data });
    saving.current = saving.current.then(() => saveVault(vault, data)).then(() => setProblem(null), e => setProblem(explain(e)));
  };

  if (!open) {
    return (
      <>
        <Head title="الخزنة السرية" onBack={onLeave} />
        <Problem text={problem} />
        {info === undefined && !problem && <div className="py-16 flex justify-center" role="status" aria-label="جاري التحميل"><Loader2 className="w-8 h-8 animate-spin" /></div>}
        {info === null && <Setup user={user} onOpen={onOpen} />}
        {info && <Locked key={info.lockedUntil} user={user} until={info.lockedUntil} onOpen={onOpen} onWiped={() => void look()} />}
      </>
    );
  }

  const { vault, data } = open;
  const topic = page.at === 'PROMPT' ? TOPICS.find(t => t.id === page.id) : undefined;
  const home = () => onPage({ at: 'HOME' });
  const title = topic ? topic.title : { HOME: 'الخزنة السرية', NOTE: 'ملاحظة', PROMPT: 'الخزنة السرية', BACKUP: 'نسخة احتياطية', PIN: 'غيّر الرقم السري' }[page.at];
  return (
    <>
      <Head title={title} onBack={page.at === 'HOME' ? onLeave : home}>
        <button type="button" onClick={lock} aria-label="اقفل الخزنة" className="arena-round shrink-0"><Lock className="w-5 h-5" /></button>
      </Head>
      <Problem text={problem} />
      {page.at === 'NOTE' ? (
        <NoteEditor
          key={page.id}
          note={data.notes.find(n => n.id === page.id)}
          onChange={text => {
            const others = data.notes.filter(n => n.id !== page.id);
            update({ ...data, notes: text.trim() ? [...others, { id: page.id, text, updatedAt: Date.now() }] : others });
          }}
          onDelete={() => {
            update({ ...data, notes: data.notes.filter(n => n.id !== page.id) });
            home();
          }}
        />
      ) : topic ? (
        <PromptPage
          key={topic.id}
          topic={topic}
          work={data.prompts[topic.id]}
          onChange={work => update({ ...data, prompts: { ...data.prompts, [topic.id]: work } })}
          onRestart={() => {
            const { [topic.id]: old, ...prompts } = data.prompts;
            const kept: Note[] = old?.reply.trim() ? [{ id: crypto.randomUUID(), text: `خلاصة: ${topic.title}\n${old.reply.trim()}`, updatedAt: Date.now() }] : [];
            update({ notes: [...data.notes, ...kept], prompts });
          }}
        />
      ) : page.at === 'BACKUP' ? (
        <Backup user={user} data={data} onDone={() => void look().then(home)} />
      ) : page.at === 'PIN' ? (
        <section className="arena-panel !py-6">
          <ChangePin
            user={user}
            onPin={async pin => {
              await saving.current;
              setOpen({ vault: await changePin(vault, pin, data), data });
              home();
            }}
          />
        </section>
      ) : (
        <Home data={data} backedUpAt={info?.backedUpAt ?? null} onPage={onPage} />
      )}
    </>
  );
};
