import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Copies on tap and says so for a moment. Some in-app browsers refuse, so then the text opens to copy by hand. */
export function useCopy(text: string): { copied: boolean; copy: () => void } {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => window.prompt('انسخه من هنا', text));
  return { copied, copy };
}

/** A link you copy by tapping it anywhere. */
export const CopyLink: React.FC<{ url: string; label: string }> = ({ url, label }) => {
  const { copied, copy } = useCopy(url);
  return (
    <button type="button" onClick={copy} aria-label={copied ? 'اتنسخ' : label} className="w-full min-h-[54px] px-4 rounded-[18px] bg-[var(--raise)] flex items-center gap-3 cursor-pointer">
      {copied ? <Check className="w-5 h-5 shrink-0 text-[var(--accent)]" aria-hidden="true" /> : <Copy className="w-5 h-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />}
      <span aria-live="polite" className="flex-1 min-w-0 text-[15px] font-semibold">
        {copied ? 'اتنسخ' : <bdi dir="ltr" className="block break-all text-[13px] leading-snug">{url.replace(/^https?:\/\//, '')}</bdi>}
      </span>
    </button>
  );
};
