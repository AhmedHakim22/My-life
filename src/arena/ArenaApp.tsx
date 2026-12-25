import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { describeAuthError, hasCloudSession, signOut } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { arenaApi, parseEntryLink } from './api';
import { ArenaPanel } from './ArenaPanel';
import { LOOKS, useLook } from './look';
import { randomAvatar } from './Runner';
import { Field, Logo, ProfileFields } from './ui';

const readEntry = () => parseEntryLink(window.location.hash.includes('join=') ? window.location.hash : '#join=');

/** One step for a new person: account, name and picture together. */
const AccountForm: React.FC<{ code: string; onDone: () => void }> = ({ code, onDone }) => {
  const [isNew, setIsNew] = useState(code !== '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(randomAvatar);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<string | null> => {
    if (!supabase) return 'السحابة مش متظبطة على النسخة دي';
    const credentials = { email: email.trim(), password };
    const { data, error: problem } = isNew
      ? await supabase.auth.signUp(credentials)
      : await supabase.auth.signInWithPassword(credentials);
    if (problem) return describeAuthError(problem.message);
    if (!data.session) return 'الحساب اتعمل بس محتاج تفعيل. كلّم اللي بعتلك اللينك.';
    // If this fails, the arena itself asks for the missing details.
    if (isNew) await arenaApi.enter(code, name, avatar).catch(e => console.warn('Entering failed:', e));
    return null;
  };

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        void submit().then(problem => {
          setBusy(false);
          if (problem) setError(problem);
          else onDone();
        });
      }}
      className="arena-panel space-y-5"
    >
      <h2 className="arena-title text-2xl">{isNew ? 'اعمل حسابك' : 'سجّل دخولك'}</h2>
      {isNew && <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />}
      <Field label="الإيميل">
        <input type="email" dir="ltr" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="arena-input" />
      </Field>
      <Field label={isNew ? 'كلمة سر، 8 حروف أو أكتر' : 'كلمة السر'}>
        <input
          type={showPassword ? 'text' : 'password'}
          dir="ltr"
          required
          minLength={isNew ? 8 : undefined}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          value={password}
          onChange={e => setPassword(e.target.value)}
          className="arena-input"
        />
      </Field>
      <label className="flex items-center gap-3 min-h-[44px] text-sm font-bold cursor-pointer">
        <input type="checkbox" checked={showPassword} onChange={e => setShowPassword(e.target.checked)} className="arena-check !mt-0" />
        <span>ورّيني كلمة السر</span>
      </label>
      <p className={isNew ? 'rounded-[18px] p-3.5 text-[15px] font-medium bg-[var(--accent)] text-[var(--on)]' : 'text-sm text-[var(--muted)]'}>
        {isNew
          ? 'اكتب كلمة السر دي في مكان عندك قبل ما تكمّل. مش بنبعت إيميلات، فلو نسيتها مش هنعرف نرجّعهالك.'
          : 'نسيت كلمة السر؟ مش بنقدر نرجّعها. اعمل حساب جديد بإيميل تاني من لينك الدعوة.'}
      </p>
      {error && <p role="alert" className="text-base font-bold text-[var(--danger)]">{error}</p>}
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">
        {busy && <Loader2 className="w-5 h-5 animate-spin" />}
        <span>{isNew ? 'ادخل الساحة' : 'دخول'}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setIsNew(!isNew);
          setError(null);
        }}
        className="w-full min-h-[44px] text-base font-bold underline underline-offset-4 cursor-pointer"
      >
        {isNew ? 'عندي حساب' : 'أول مرة هنا؟ اعمل حساب'}
      </button>
    </form>
  );
};

export const ArenaApp: React.FC = () => {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [entry, setEntry] = useState(readEntry);
  const [linksOpened, setLinksOpened] = useState(0);
  const look = useLook();

  // The page's own ground, so nothing else shows when the phone bounces past the end.
  useEffect(() => {
    document.body.style.background = LOOKS.find(l => l.id === look)!.ground;
  }, [look]);

  useEffect(() => {
    void hasCloudSession().then(setSignedIn);
    // Opening a link while the page is already open changes only the hash.
    const onHashChange = () => {
      setEntry(readEntry());
      setLinksOpened(n => n + 1);
    };
    window.addEventListener('hashchange', onHashChange);
    const subscription = supabase?.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') setSignedIn(false);
    });
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      subscription?.data.subscription.unsubscribe();
    };
  }, []);

  return (
    <main className={`arena look-${look} min-h-screen max-w-xl mx-auto px-4 pt-6 pb-8 space-y-5`} dir="rtl">
      {signedIn === false && (
        <header>
          <h1 className="arena-title text-[36px] flex items-center gap-3">
            <Logo size={48} />
            <span>مِرماح</span>
          </h1>
          <p className="mt-2 text-[var(--muted)]">المِرماح لعبة خيل تراثية من الصعيد. وهنا الساحة ليك: اختار تحدي، خلّص مهام يومك، وشوف ترتيبك وسط الناس.</p>
        </header>
      )}
      {signedIn === null && (
        <div className="py-16 flex justify-center" role="status" aria-label="جاري التحميل">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      )}
      {signedIn === false && <AccountForm key={linksOpened} code={entry.code} onDone={() => setSignedIn(true)} />}
      {signedIn && <ArenaPanel key={linksOpened} fullPage entryCode={entry.code} openChallengeId={entry.challengeId} onSignOut={() => void signOut()} />}
    </main>
  );
};
