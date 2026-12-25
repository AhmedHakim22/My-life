import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { hasCloudSession, signOut } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { AccountForm } from './AccountForm';
import { parseEntryLink } from './api';
import { ArenaPanel } from './ArenaPanel';
import { LOOKS, useLook } from './look';
import { forgetReminder } from './reminder';
import { dropSession, forgetState, keptUser, readState } from './saved';
import { Logo, NAME_STORY } from './ui';

const readEntry = () => parseEntryLink(window.location.hash.includes('join=') ? window.location.hash : '#join=');

export const ArenaApp: React.FC = () => {
  const [signedIn, setSignedIn] = useState<boolean | null>(() => (readState() ? true : null));
  const [entry, setEntry] = useState(readEntry);
  const [linksOpened, setLinksOpened] = useState(0);
  const [deleted, setDeleted] = useState<{ vaultGone: boolean } | null>(null);
  const look = useLook();

  // The page's own ground, so nothing else shows when the phone bounces past the end.
  useEffect(() => {
    document.body.style.background = LOOKS.find(l => l.id === look)!.ground;
  }, [look]);

  useEffect(() => {
    // Without a connection an old session cannot be renewed, so the answer would be a wrong "no".
    if (signedIn === null) void hasCloudSession().then(setSignedIn);
    // Opening a link while the page is already open changes only the hash.
    const onHashChange = () => {
      setEntry(readEntry());
      setLinksOpened(n => n + 1);
    };
    window.addEventListener('hashchange', onHashChange);
    const subscription = supabase?.auth.onAuthStateChange(event => {
      if (event !== 'SIGNED_OUT') return;
      setSignedIn(false);
      forgetState();
      void forgetReminder(); // Also when the session ended by itself.
    });
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      subscription?.data.subscription.unsubscribe();
    };
  }, []);

  const leave = () => {
    // The next person on this phone starts from the first screen.
    window.history.replaceState(null, '');
    void (async () => {
      await forgetReminder();
      if (navigator.onLine) await Promise.race([signOut(), new Promise(done => setTimeout(done, 5000))]).catch(e => console.warn('Signed out on this device only:', e));
      forgetState();
      if (!keptUser()) return;
      dropSession();
      window.location.reload(); // Nothing of the session may stay in memory.
    })();
  };

  const leaveForGood = (vaultGone: boolean) => {
    setDeleted({ vaultGone });
    setSignedIn(false);
    window.scrollTo(0, 0);
    leave();
  };

  return (
    <main className={`arena look-${look} min-h-screen max-w-xl mx-auto px-4 pt-6 pb-8 space-y-5`} dir="rtl">
      {signedIn === false && (
        <header>
          <h1 className="arena-title text-[36px] flex items-center gap-3">
            <Logo size={48} />
            <span>مِرماح</span>
          </h1>
          <p className="mt-2 leading-relaxed text-[var(--muted)]">{NAME_STORY}</p>
        </header>
      )}
      {signedIn === null && (
        <div className="py-16 flex justify-center" role="status" aria-label="جاري التحميل">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      )}
      {signedIn === false && deleted && (
        <section role="status" className="arena-panel space-y-2">
          <h2 className="arena-title text-2xl">حسابك اتمسح</h2>
          <p className="text-[15px] leading-relaxed text-[var(--muted)]">
            {deleted.vaultGone ? 'كل بياناتك اتمسحت معاه. ولو حبيت ترجع، ادخل بلينك من صاحبك.' : 'بس ماعرفناش نمسح الخزنة من الجهاز ده. لو كان عندك خزنة، امسح بيانات الموقع من إعدادات المتصفح.'}
          </p>
        </section>
      )}
      {signedIn === false && (
        <AccountForm
          key={linksOpened}
          code={entry.code}
          onDone={() => {
            setDeleted(null);
            setSignedIn(true);
          }}
        />
      )}
      {signedIn && <ArenaPanel key={linksOpened} fullPage entryCode={entry.code} openChallengeId={entry.challengeId} onSignOut={leave} onDeleted={leaveForGood} />}
    </main>
  );
};
