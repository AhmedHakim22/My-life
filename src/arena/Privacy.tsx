import React, { useRef } from 'react';
import { X } from 'lucide-react';

const SECTIONS: { title: string; points: string[] }[] = [
  {
    title: 'ليك إنت بس',
    points: [
      'الخزنة السرية متشفّرة على جهازك، ومش بتتبعت لينا أصلًا.',
      'مهامك الخاصة، والحاجات الخاصة جوه أي روتين، مش بتظهر لحد غيرك في مِرماح. بنحفظها على حسابك عشان تلاقيها من أي جهاز.',
      'في تحديات العبادة، محدش بيشوف مين معاه ولا خلّص إيه. بيظهر العدد بس.'
    ]
  },
  {
    title: 'اللي بيظهر للناس',
    points: [
      'اسمك اللي اخترته وشخصيتك الكرتون. عشان كده اختار أي اسم يعجبك.',
      'في التحديات العادية: الأيام اللي خلّصتها وترتيبك وإطارك.',
      'في ترتيب الالتزام العام: رقم نقاط الأسبوع بس. مهامك الخاصة بتزوّد الرقم، بس محدش بيشوف هي إيه. والعبادة مش بتدخل فيه.',
      'تفاصيل مهامك مقفولة من الأول، ومش بتظهر غير لو إنت فتحتها من جوه التحدي.'
    ]
  },
  {
    title: 'اللي إدارة مِرماح بتشوفه',
    points: [
      'عشان المكان يفضل آمن ومنظّم: اسمك وشخصيتك، ومين دعاك، وعدد تحدياتك من غير العبادة، وآخر نشاط ليك بالتقريب.',
      'صفحة الإدارة مفيهاش إيميلك، ولا مهامك الخاصة، ولا أي حاجة من خزنتك.'
    ]
  },
  {
    title: 'اللي بنحفظه',
    points: [
      'إيميلك عشان تدخل بيه، وكلمة سرك محفوظة متشفّرة، فمحدش يقدر يقراها.',
      'اسمك وشخصيتك وأصحابك هنا، وتحدياتك وعلاماتك فيها.',
      'آخر حاجة شفتها في مِرماح بتتحفظ على جهازك، عشان يفتح من غير نت. بتتمسح لما تعمل خروج.',
      'لو شغّلت التذكير: عنوان التنبيهات بتاع جهازك والساعة اللي اخترتها، وبيتمسحوا لما توقفه أو تعمل خروج. والتنبيه كلام عام، من غير مهامك.',
      'مفيش إعلانات، ومفيش برامج بتتتبّعك.'
    ]
  },
  {
    title: 'لو حبيت تمشي',
    points: [
      'تقدر تمسح حسابك وبياناتك بنفسك في أي وقت، من آخر صفحة «أنا».',
      'لو اقترحت تحدي ونزل للناس، بيفضل شغال للي جواه، بس من غير اسمك.'
    ]
  },
  {
    title: 'قواعد المكان',
    points: [
      'من غير أرقام تليفون أو لينكات أو إيميلات في الأسماء والتحديات. ده لأمان الكل.',
      'لو حد خالف القواعد، الإدارة تقدر توقف حسابه، وبتكتبله السبب.'
    ]
  }
];

/** The one place that explains who sees what. A small link opens it, so it never interrupts anyone. */
export const PrivacyLink: React.FC = () => {
  const page = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => page.current?.showModal()} className="mx-auto block min-h-[44px] px-3 text-sm font-semibold text-[var(--muted)] underline underline-offset-4 cursor-pointer">
        الخصوصية والسياسات
      </button>
      <dialog ref={page} aria-labelledby="privacy-title" className="arena-sheet">
        <div className="mx-auto max-w-[560px] px-4 pb-10 space-y-5">
          <header className="sticky top-0 py-4 flex items-center justify-between gap-3 bg-[var(--bg)]">
            <h1 id="privacy-title" className="arena-title text-2xl">خصوصيتك أمانة عندنا</h1>
            <button type="button" onClick={() => page.current?.close()} aria-label="اقفل" className="arena-round shrink-0"><X className="w-6 h-6" /></button>
          </header>
          <p className="!mt-0 text-[15px] leading-relaxed text-[var(--muted)]">بنحفظ أقل حاجة تخلّي مِرماح يشتغل، وبنقولك هنا مين بيشوف إيه بالظبط.</p>
          {SECTIONS.map(({ title, points }) => (
            <section key={title} className="arena-panel">
              <h2 className="mb-3 font-bold">{title}</h2>
              <ul className="space-y-2.5 list-disc ps-5 text-[15px] leading-relaxed">
                {points.map(point => <li key={point}>{point}</li>)}
              </ul>
            </section>
          ))}
        </div>
      </dialog>
    </>
  );
};
