import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from './clipboard';

/** Copies on tap and says how it went for a moment. */
export function useCopy(text: string, idle: string): { copied: boolean; label: string; copy: () => void } {
  const [result, setResult] = useState<'COPIED' | 'FAILED' | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2500);
    return () => clearTimeout(timer);
  }, [result]);
  return {
    copied: result === 'COPIED',
    label: result === 'COPIED' ? 'اتنسخ' : result === 'FAILED' ? 'ماتنسخش. جرّب تاني' : idle,
    copy: () => void copyText(text).then(ok => setResult(ok ? 'COPIED' : 'FAILED'))
  };
}

/** A button that copies. What it copies is not shown, because links look strange. */
export const CopyButton: React.FC<{ text: string; label: string; isMain?: boolean }> = ({ text, label: idle, isMain }) => {
  const { copied, label, copy } = useCopy(text, idle);
  const Icon = copied ? Check : Copy;
  return (
    <button type="button" onClick={copy} className={`arena-btn ${isMain ? 'arena-btn-main' : 'arena-btn-line'} w-full`}>
      <Icon className="w-5 h-5" aria-hidden="true" />
      <span aria-live="polite">{label}</span>
    </button>
  );
};
