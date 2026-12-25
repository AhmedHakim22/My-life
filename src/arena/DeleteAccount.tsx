import React, { useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { arenaApi } from './api';
import { forgetTicks } from './outbox';
import { Field } from './ui';
import { wipeVault } from './vault';

/** vaultGone is false when this browser did not let us delete the vault. The account is gone either way. */
export type OnDeleted = (vaultGone: boolean) => void;

/** Asks for the password, then deletes the account on the server and what this phone keeps for it. */
export const DeleteAccount: React.FC<{ user: string; onDeleted: OnDeleted }> = ({ user, onDeleted }) => {
  const page = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await arenaApi.deleteAccount(password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    forgetTicks(user);
    const vaultGone = await wipeVault(user).then(
      () => true,
      e => {
        console.warn('Vault not deleted:', e);
        return false;
      }
    );
    onDeleted(vaultGone);
  };

  return (
    <>
      <button type="button" onClick={() => page.current?.showModal()} className="mx-auto block min-h-[44px] px-3 text-sm font-semibold text-[var(--muted)] underline underline-offset-4 cursor-pointer">
        امسح حسابي
      </button>
      <dialog
        ref={page}
        aria-labelledby="delete-title"
        className="arena-sheet"
        onCancel={e => busy && e.preventDefault()}
        onClose={() => {
          setPassword('');
          setError(null);
        }}
      >
        <div className="mx-auto max-w-[560px] px-4 pb-10 space-y-5">
          <header className="sticky top-0 py-4 flex items-center justify-between gap-3 bg-[var(--bg)]">
            <h1 id="delete-title" className="arena-title text-2xl">تمسح حسابك؟</h1>
            <button type="button" disabled={busy} onClick={() => page.current?.close()} aria-label="اقفل" className="arena-round shrink-0"><X className="w-6 h-6" /></button>
          </header>
          <section className="!mt-0 arena-panel">
            <h2 className="mb-3 font-bold">ده هيتمسح ومش هيرجع</h2>
            <ul className="space-y-2.5 list-disc ps-5 text-[15px] leading-relaxed">
              <li>إيميلك واسمك وشخصيتك</li>
              <li>تحدياتك ونقاطك وشاراتك وإطارك</li>
              <li>مهامك الخاصة وأصحابك هنا</li>
              <li>خزنتك السرية على الجهاز ده. لو محتاج اللي فيها، نزّل نسخة احتياطية الأول.</li>
            </ul>
          </section>
          <p className="px-1 text-[15px] leading-relaxed text-[var(--muted)]">صاحبك هيكمّل تحديه عادي، ومش هيخسر حاجة.</p>
          <form
            onSubmit={e => {
              e.preventDefault();
              void submit();
            }}
            className="arena-panel space-y-4"
          >
            <Field label="اكتب كلمة السر عشان نتأكد إنه إنت">
              <input type="password" dir="ltr" required maxLength={72} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="arena-input" />
            </Field>
            {error && <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">{error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="submit" disabled={busy || !password} className="arena-btn bg-[var(--danger)] text-[var(--bg)]">
                {busy && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>امسح حسابي</span>
              </button>
              <button type="button" disabled={busy} onClick={() => page.current?.close()} className="arena-btn arena-btn-line">إلغاء</button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
};
