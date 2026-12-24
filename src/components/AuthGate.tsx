import React, { useEffect, useState } from 'react';
import { Loader2, LogIn } from 'lucide-react';
import { checkAppAccess, signIn, signOut, type AppAccess } from '../lib/auth';

/** Keeps the app closed until the owner signs in. Friends' accounts are sent to their own page. */
export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [gate, setGate] = useState<AppAccess | 'CHECKING'>('CHECKING');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void checkAppAccess().then(access => {
      if (active) setGate(access);
    });
    return () => {
      active = false;
    };
  }, []);

  if (gate === 'OWNER') return <>{children}</>;

  if (gate === 'CHECKING') {
    return (
      <div className="min-h-screen bg-[#070a12] flex items-center justify-center" role="status" aria-label="جاري التحميل">
        <Loader2 className="w-9 h-9 text-sky-400 animate-spin" />
      </div>
    );
  }

  if (gate === 'NOT_OWNER' || gate === 'UNREACHABLE') {
    const isFriend = gate === 'NOT_OWNER';
    return (
      <main className="min-h-screen bg-[#070a12] flex items-center justify-center p-5" dir="rtl">
        <div className="apple-card w-full max-w-sm rounded-[28px] p-6 space-y-4 text-center">
          <h1 className="text-xl font-black text-white">{isFriend ? 'مَسار لصاحبه بس' : 'معرفناش نوصل للسيرفر'}</h1>
          <p className="text-sm text-slate-400">
            {isFriend ? 'حسابك شغال في صفحة ساحة التحديات.' : 'شوف النت وجرّب تاني. بياناتك على الجهاز زي ما هي.'}
          </p>
          {isFriend ? (
            <a href="/arena/" className="apple-btn-primary min-h-[48px] rounded-2xl text-sm flex items-center justify-center">
              افتح ساحة التحديات
            </a>
          ) : (
            <button type="button" onClick={() => window.location.reload()} className="apple-btn-primary w-full min-h-[48px] rounded-2xl text-sm">
              جرّب تاني
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut().then(() => setGate('SIGNED_OUT'))}
            className="w-full min-h-[44px] text-sm font-bold text-slate-400 hover:text-white cursor-pointer"
          >
            ادخل بحساب تاني
          </button>
        </div>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    const problem = await signIn(email, password);
    const access = problem ? null : await checkAppAccess();
    setIsSubmitting(false);
    if (access) setGate(access);
    else setError(problem);
  };

  const inputClass =
    'w-full min-h-[48px] rounded-2xl bg-white/[0.06] border border-white/[0.12] px-4 text-base text-white select-text focus:outline-none focus:border-sky-400';

  return (
    <main className="min-h-screen bg-[#070a12] flex items-center justify-center p-5" dir="rtl">
      <form onSubmit={handleSubmit} className="apple-card w-full max-w-sm rounded-[28px] border border-white/[0.1] p-6 space-y-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-black text-white">مَسار</h1>
          <p className="text-sm text-slate-400">سجّل دخولك عشان تفتح بياناتك. مرة واحدة بس على كل جهاز.</p>
        </div>

        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-slate-200">الإيميل</span>
          <input
            type="email"
            dir="ltr"
            required
            autoComplete="username"
            value={email}
            onChange={e => setEmail(e.target.value)}
            className={inputClass}
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-slate-200">كلمة السر</span>
          <input
            type="password"
            dir="ltr"
            required
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>

        {error && (
          <p role="alert" className="text-sm font-bold text-rose-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="apple-btn-primary w-full min-h-[48px] rounded-2xl text-sm font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
          <span>{isSubmitting ? 'جاري الدخول...' : 'دخول'}</span>
        </button>
      </form>
    </main>
  );
};
