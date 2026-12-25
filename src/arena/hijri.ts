import { useEffect, useState } from 'react';

const STORE = 'mermah-hijri';

/** The Umm al-Qura calculation on the device. It can be a day away from what Egypt announces. */
export const calculatedHijri = (day: string): string =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${day}T12:00:00Z`))
    .replace(/\s*هـ$/, '');

/** Today's date from دار الإفتاء, kept for the day. The calculation stands in only when it cannot be reached. */
export function useHijri(day: string): string | null {
  const kept = localStorage.getItem(STORE)?.split('|');
  const known = kept?.[0] === day ? kept[1] : null;
  const [answer, setAnswer] = useState<{ day: string; text: string } | null>(null);
  useEffect(() => {
    if (known) return;
    let isCurrent = true;
    fetch(`/api/hijri?day=${day}`)
      .then(r => r.json())
      .then(({ hijri }: { hijri: string | null }) => {
        if (!hijri) throw new Error('No date');
        localStorage.setItem(STORE, `${day}|${hijri}`);
        return hijri;
      })
      .catch(() => calculatedHijri(day))
      .then(text => isCurrent && setAnswer({ day, text }));
    return () => {
      isCurrent = false;
    };
  }, [day, known]);
  return known ?? (answer?.day === day ? answer.text : null);
}
