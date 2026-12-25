import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { describeAuthError } from '../lib/auth';
import { isEasyPassword } from '../lib/password';
import { supabase } from '../lib/supabase';
import { arenaApi, ERROR_TEXT, parseEntryLink, type FriendLink } from './api';
import { hasContact } from './contact';
import { RecoveryCode } from './RecoveryCode';
import { shortName } from './names';
import { PrivacyLink } from './Privacy';
import { LAW } from './Friends';
import { randomAvatar, Runner } from './Runner';
import { Field, ProfileFields } from './ui';

type Step = 'SIGN_IN' | 'LINK' | 'PROFILE' | 'ACCOUNT' | 'FORGOT';
const TITLES: Record<Step, string> = {
  SIGN_IN: 'أهلًا بيك تاني',
  LINK: 'مِرماح بالدعوة بس',
  PROFILE: 'إنت مين؟',
  ACCOUNT: 'آخر خطوة',
  FORGOT: 'رجّع حسابك'
};
const NEXT: Record<Step, string> = { SIGN_IN: 'دخول', LINK: 'كمّل', PROFILE: 'كمّل', ACCOUNT: 'يلا نبدأ', FORGOT: 'رجّعه' };
const OLD_LINK = 'اللينك ده مش شغّال. اطلب لينك جديد من صاحبك.';

/** Signing in, joining in two short steps, or coming back with a recovery code. */
export const AccountForm: React.FC<{ code: string; onDone: () => void }> = ({ code, onDone }) => {
  const [step, setStep] = useState<Step>(code ? 'PROFILE' : 'LINK');
  const [link, setLink] = useState(code);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [recovery, setRecovery] = useState('');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(randomAvatar);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);

  const [from, setFrom] = useState<FriendLink | null>(null);

  /** Reads the link. Returns what is wrong with it, or null. */
  const readLink = async (text: string): Promise<string | null> => {
    const found = await arenaApi.inviteFrom(text);
    setFrom(found);
    if (!found) return OLD_LINK;
    return found.kind === 'FRIEND' && found.full ? `دعوات ${shortName(found.name)} كملت. اطلب لينك من صاحب تاني.` : null;
  };

  const go = (next: Step, problem: string | null = null) => {
    setStep(next);
    setError(problem);
    window.scrollTo(0, 0);
  };

  // An old link is caught here, before anyone fills in a form.
  useEffect(() => {
    if (code) readLink(code).then(problem => problem && go('LINK', problem), e => console.warn('Link not checked:', e));
  }, [code]);

  const submit = async (): Promise<string | null> => {
    if (!supabase) return 'السحابة مش متظبطة على النسخة دي';
    if (step === 'LINK') {
      const problem = await readLink(parseEntryLink(link).code);
      if (problem) return problem;
      go('PROFILE');
      return null;
    }
    if (step === 'PROFILE') {
      if (hasContact(name)) return ERROR_TEXT.NO_CONTACT;
      go('ACCOUNT');
      return null;
    }
    const credentials = { email: email.trim(), password };
    if (step !== 'SIGN_IN' && isEasyPassword(password, credentials.email)) return ERROR_TEXT.EASY_PASSWORD;
    if (step === 'FORGOT') {
      const next = await arenaApi.recover(credentials.email, recovery, password);
      const { error: problem } = await supabase.auth.signInWithPassword(credentials);
      // The password is already changed, so a failed sign-in only needs another try with it.
      if (problem) go('SIGN_IN', 'كلمة السر اتغيّرت. ادخل بيها دلوقتي.');
      setNewCode(next);
      return null;
    }
    if (step === 'SIGN_IN') {
      const { error: problem } = await supabase.auth.signInWithPassword(credentials);
      if (problem) return describeAuthError(problem.message);
      onDone();
      return null;
    }
    const { data, error: problem } = await supabase.auth.signUp(credentials);
    if (problem) return describeAuthError(problem.message);
    if (!data.session) return 'الحساب اتعمل بس محتاج تفعيل. كلّم اللي بعتلك اللينك.';
    try {
      await arenaApi.enter(parseEntryLink(link).code, name, avatar);
      setNewCode(await arenaApi.newRecovery());
    } catch (e) {
      // The arena itself asks for whatever is missing.
      console.warn('Joining is not finished:', e);
      onDone();
    }
    return null;
  };

  if (newCode) {
    return (
      <RecoveryCode
        code={newCode}
        onDone={() => {
          setNewCode(null);
          if (step !== 'SIGN_IN') onDone();
        }}
      />
    );
  }

  const isNew = step === 'ACCOUNT' || step === 'FORGOT';
  const other = (label: string, next: Step) => (
    <button type="button" onClick={() => go(next)} className="w-full min-h-[44px] text-base font-bold underline underline-offset-4 cursor-pointer">{label}</button>
  );

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        void submit()
          .catch((problem: Error) => problem.message)
          .then(problem => {
            setBusy(false);
            if (problem) setError(problem);
          });
      }}
      className="arena-panel space-y-5"
    >
      <div>
        {(step === 'PROFILE' || step === 'ACCOUNT') && <p className="text-sm font-semibold text-[var(--muted)]">خطوة {step === 'PROFILE' ? 1 : 2} من 2</p>}
        <h2 className="arena-title text-2xl">{TITLES[step]}</h2>
      </div>

      {step === 'PROFILE' && from?.kind === 'FRIEND' && (
        <div className="p-3 rounded-[18px] bg-[var(--raise)] flex items-center gap-3">
          <Runner avatar={from.avatar} size={48} />
          <p className="flex-1 min-w-0 text-[15px] leading-relaxed"><b className="break-words">{shortName(from.name)}</b> اختارك من أقرب الناس ليه. أول ما تدخل هتبقوا أصحاب هنا.</p>
        </div>
      )}
      {step === 'LINK' && <p className="!mt-2.5 text-[15px] leading-relaxed text-[var(--muted)]">{LAW} اطلب لينك من صاحبك اللي جوه، وادخل بيه.</p>}
      {step === 'LINK' && (
        <Field label="معاك اللينك؟ حطه هنا">
          <input required dir="ltr" value={link} onChange={e => setLink(e.target.value)} className="arena-input" />
        </Field>
      )}
      {step === 'PROFILE' && <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />}
      {(step === 'SIGN_IN' || isNew) && (
        <>
          <Field label="الإيميل">
            <input type="email" dir="ltr" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="arena-input" />
          </Field>
          {step === 'FORGOT' && (
            <Field label="كود الاسترجاع">
              <input dir="ltr" required autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX" value={recovery} onChange={e => setRecovery(e.target.value)} className="arena-input" />
            </Field>
          )}
          <Field label={step === 'FORGOT' ? 'كلمة سر جديدة، من 6 حروف أو أرقام' : isNew ? 'كلمة سر، من 6 حروف أو أرقام' : 'كلمة السر'}>
            <input
              type={showPassword ? 'text' : 'password'}
              dir="ltr"
              required
              minLength={isNew ? 6 : undefined}
              maxLength={72}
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
        </>
      )}

      {error && <p role="alert" className="text-base font-bold text-[var(--danger)]">{error}</p>}
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">
        {busy && <Loader2 className="w-5 h-5 animate-spin" />}
        <span>{NEXT[step]}</span>
      </button>
      <div>
        {step === 'SIGN_IN' && other('نسيت كلمة السر', 'FORGOT')}
        {step === 'SIGN_IN' && other('أول مرة هنا', link && from ? 'PROFILE' : 'LINK')}
        {step === 'ACCOUNT' && other('ارجع خطوة', 'PROFILE')}
        {step !== 'SIGN_IN' && other(step === 'FORGOT' ? 'ارجع للدخول' : 'عندي حساب', 'SIGN_IN')}
        {step === 'FORGOT' && <p className="mt-2 text-sm text-[var(--muted)]">مش لاقي الكود؟ مش هنعرف نرجّع الحساب من غيره. اعمل حساب جديد بإيميل تاني.</p>}
        {(step === 'PROFILE' || step === 'ACCOUNT') && <PrivacyLink />}
      </div>
    </form>
  );
};
