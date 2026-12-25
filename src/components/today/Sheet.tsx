import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** A panel that slides over the bottom of the screen. Closes with Escape, the X, or a tap outside. */
export const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={e => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
      className="arena look-sky m-0 mx-auto mt-auto sm:my-auto w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] !bg-[var(--panel)] backdrop:bg-black/70"
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="arena-title text-xl">{title}</h2>
          <button type="button" aria-label="اقفل" onClick={() => ref.current?.close()} className="arena-round shrink-0 !bg-[var(--raise)]">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
};
