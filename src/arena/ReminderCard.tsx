import React, { useEffect, useState } from 'react';
import { Bell, Loader2 } from 'lucide-react';
import { changeHour, DEFAULT_HOUR, hourName, HOURS, readReminder, turnOff, turnOn, type Reminder } from './reminder';
import { vaultInfo } from './vault';

/** One reminder a day, off until the person turns it on. */
export const ReminderCard: React.FC<{ user: string }> = ({ user }) => {
  const [reminder, setReminder] = useState<Reminder>({ kind: 'NONE' });
  const [hasVault, setHasVault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isHere = true;
    const read = async () => {
      const next = await readReminder();
      const vault = next.kind === 'ADD_TO_HOME' && (await vaultInfo(user)) !== null;
      if (!isHere) return;
      setReminder(next);
      setHasVault(vault);
    };
    const readQuietly = () => void read().catch(e => console.warn('Reminder not read:', e));
    readQuietly();
    // They may come back from the phone's settings.
    const onReturn = () => {
      if (document.visibilityState === 'visible') readQuietly();
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      isHere = false;
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [user]);

  const change = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setReminder(await readReminder());
    } catch (e) {
      console.warn('Reminder not changed:', e);
      // Our own messages are in Arabic. The browser's are not.
      const message = (e as Error).message;
      setError(/[\u0621-\u064A]/.test(message) ? message : 'التذكير ماشتغلش على الجهاز ده. جرّب تاني كمان شوية');
    }
    setBusy(false);
  };

  if (reminder.kind === 'NONE') return null;
  const isOn = reminder.kind === 'READY' && reminder.hour !== null;
  return (
    <section className="arena-panel space-y-3">
      <h2 className="flex items-center gap-2.5 font-bold">
        <Bell className="w-5 h-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span>{isOn ? 'التذكير شغال' : 'تذكير كل يوم'}</span>
      </h2>
      <p className="text-[15px] leading-relaxed text-[var(--muted)]">تنبيه واحد في اليوم، لو لسه فاضلك حاجة. ولو خلّصت بدري مش هيجيلك.</p>

      {reminder.kind === 'ADD_TO_HOME' && (
        <>
          <p className="text-[15px] font-semibold">على الآيفون، ضيف مِرماح لشاشتك الأول:</p>
          <ol className="space-y-2 list-decimal ps-5 text-[15px] leading-relaxed">
            <li>افتح قايمة المشاركة في المتصفح.</li>
            <li>اختار «إضافة إلى الشاشة الرئيسية».</li>
            <li>افتح مِرماح من الأيقونة الجديدة، وسجّل دخولك، وشغّل التذكير من هنا.</li>
          </ol>
          {hasVault && <p className="text-[15px] leading-relaxed font-semibold">خزنتك مش هتتنقل لوحدها. نزّل نسخة احتياطية منها قبل ما تبدأ.</p>}
        </>
      )}

      {reminder.kind === 'REFUSED' && <p className="text-[15px] leading-relaxed font-semibold">التنبيهات مقفولة لمِرماح. افتحها من إعدادات جهازك وارجع هنا.</p>}

      {reminder.kind === 'READY' && reminder.hour === null && (
        <button type="button" disabled={busy} onClick={() => void change(() => turnOn(reminder.key, DEFAULT_HOUR))} className="arena-btn arena-btn-line w-full">
          {busy && <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />}
          <span>شغّل التذكير</span>
        </button>
      )}

      {reminder.kind === 'READY' && reminder.hour !== null && (
        <div className="grid grid-cols-2 gap-2">
          <select aria-label="ساعة التذكير" disabled={busy} value={reminder.hour} onChange={e => void change(() => changeHour(Number(e.target.value)))} className="arena-input">
            {HOURS.map(hour => <option key={hour} value={hour}>الساعة {hourName(hour)}</option>)}
          </select>
          <button type="button" disabled={busy} onClick={() => void change(turnOff)} className="arena-btn arena-btn-line">وقّف التذكير</button>
        </div>
      )}
      {error && <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">{error}</p>}
    </section>
  );
};
