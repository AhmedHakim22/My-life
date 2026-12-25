import React, { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';

/** Shows a new recovery code. It cannot be shown again, because the server keeps no copy. */
export const RecoveryCode: React.FC<{ code: string; onDone: () => void }> = ({ code, onDone }) => {
  const [copied, setCopied] = useState(false);
  return (
    <section className="arena-panel space-y-5 text-center">
      <KeyRound className="mx-auto w-12 h-12 text-[var(--accent)]" aria-hidden="true" />
      <div>
        <h2 className="arena-title text-2xl">احفظ الكود ده</h2>
        <p className="mt-2 text-[15px] leading-relaxed">لو نسيت كلمة السر، ده اللي هيرجّع حسابك. صوّره أو اكتبه في ورقة، وما تديهوش لحد.</p>
      </div>
      <p dir="ltr" className="arena-title text-[clamp(20px,6.6vw,28px)] whitespace-nowrap select-all rounded-[18px] py-4 bg-[var(--raise)]">{code}</p>
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => setCopied(false))}
          className="arena-btn arena-btn-line w-full"
        >
          {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
          <span>{copied ? 'اتنسخ' : 'انسخ الكود'}</span>
        </button>
        <button type="button" onClick={onDone} className="arena-btn arena-btn-main w-full">حفظته، كمّل</button>
      </div>
    </section>
  );
};
