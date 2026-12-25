import React, { useEffect, useState, useRef } from 'react';
import { useAppStore } from './stores/appStore';
import { HeaderNav } from './components/HeaderNav';
import { SectionSwitch } from './components/SectionSwitch';
import { SectionsHub } from './components/SectionsHub';
import './arena/arena.css';
import { BottomNav } from './components/BottomNav';
import { SmartToday } from './components/SmartToday';
import { GoalsWorkspace } from './components/GoalsWorkspace';
import { UniversityWorkspace } from './components/UniversityWorkspace';
import { LearningWorkspace } from './components/LearningWorkspace';
import { BookLibrary } from './components/BookLibrary';
import { FalconWorkspace } from './components/FalconWorkspace';
import { JournalWorkspace } from './components/JournalWorkspace';
import { AnalyticsView } from './components/AnalyticsView';
import { FaithWorkspace } from './components/FaithWorkspace';
import { FitnessWorkspace } from './components/FitnessWorkspace';
import { ChallengesWorkspace } from './components/ChallengesWorkspace';
import { WeeklyScheduleWorkspace } from './components/WeeklyScheduleWorkspace';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { NotificationSettingsModal } from './components/NotificationSettingsModal';
import { DynamicIslandWidget } from './components/DynamicIslandWidget';
import { WifiOff, Loader2, BookMarked, GraduationCap, X } from 'lucide-react';
import { getNotificationSettings, sendLocalNotification } from './lib/notifications';
import {
  subscribeToRealtimeSync,
  unsubscribeFromRealtimeSync,
  registerRemoteChangeHandler,
  pullAllFromSupabase,
  processSyncQueue,
  scheduleAutoPush,
  flushAutoPush
} from './lib/sync';
import { restorePlanLinksOnce } from './engines/planLinksRepair';
import { clearOld2026PlanOnce } from './engines/cleanup2026';

export const App: React.FC = () => {
  const { 
    isLoaded, 
    loadAllData, 
    activeTab, 
    setActiveTab,
    toastMessage, 
    prayers,
    isSyncModalOpen,
    setSyncModalOpen,
    isNotifModalOpen,
    setNotifModalOpen
  } = useAppStore();
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isOfflineBannerDismissed, setIsOfflineBannerDismissed] = useState(false);
  const lastNotifiedPrayerRef = useRef<string>('');

  useEffect(() => {
    let cancelled = false;

    registerRemoteChangeHandler(() => {
      loadAllData(true);
    });

    // Show what is on the device, then read the cloud, and only then upload.
    const start = async () => {
      await processSyncQueue();
      await loadAllData(true);
      const pulled = await pullAllFromSupabase();
      if (cancelled || !pulled.success) return;
      await restorePlanLinksOnce();
      const cleared = await clearOld2026PlanOnce();
      await loadAllData(true);
      if (cleared.tasksDeleted > 0) {
        useAppStore.getState().showToast(`اتمسحت ${cleared.tasksDeleted} مهمة قديمة، وبداية جديدة لـ2027 ✨`);
      }
      subscribeToRealtimeSync();
      scheduleAutoPush();
    };
    start().catch(err => console.error('Startup sync failed:', err));

    // 3. Auto-sync whenever tab or window gains focus (switching from Phone to Laptop or vice versa)
    const handleSyncOnResume = async () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        const res = await pullAllFromSupabase();
        if (res.count > 0) {
          await loadAllData(true);
        }
      }
    };

    // 4. Instantly flush any pending writes before app is backgrounded or tab closed
    const handleFlushOnLeave = () => {
      if (document.visibilityState === 'hidden') {
        void flushAutoPush();
      }
    };

    window.addEventListener('focus', handleSyncOnResume);
    document.addEventListener('visibilitychange', handleSyncOnResume);
    document.addEventListener('visibilitychange', handleFlushOnLeave);
    window.addEventListener('pagehide', handleFlushOnLeave);
    window.addEventListener('beforeunload', handleFlushOnLeave);

    // 5. Periodic safety pull; realtime already delivers changes as they happen
    const periodicSync = setInterval(async () => {
      if (navigator.onLine && document.visibilityState === 'visible') {
        const res = await pullAllFromSupabase();
        if (res.count > 0) {
          await loadAllData(true);
        }
      }
    }, 5 * 60000);

    const handleOnline = () => {
      setIsOnline(true);
      scheduleAutoPush();
      setIsOfflineBannerDismissed(false);
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      unsubscribeFromRealtimeSync();
      window.removeEventListener('focus', handleSyncOnResume);
      document.removeEventListener('visibilitychange', handleSyncOnResume);
      document.removeEventListener('visibilitychange', handleFlushOnLeave);
      window.removeEventListener('pagehide', handleFlushOnLeave);
      window.removeEventListener('beforeunload', handleFlushOnLeave);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(periodicSync);
    };
  }, [loadAllData]);

  // Periodic intelligent prayer times reminder check (every 60s)
  useEffect(() => {
    const checkPrayerReminders = () => {
      const settings = getNotificationSettings();
      if (!settings.enabled || !settings.prayers || !prayers?.nextPrayer) return;

      const next = prayers.nextPrayer;
      const mins = next.minutesRemaining ?? -1;

      // Send reminder when 10 minutes or less remain until next prayer
      if (mins <= 10 && mins >= 0) {
        const notifKey = `${next.nameArabic}-${next.timeFormatted}`;
        if (lastNotifiedPrayerRef.current !== notifKey) {
          lastNotifiedPrayerRef.current = notifKey;
          sendLocalNotification(`🕌 حان وقت الاستعداد لصلاة ${next.nameArabic}`, {
            body: `تبقى ${mins === 0 ? 'لحظات' : `${mins} دقائق`} على أذان ${next.nameArabic} (${next.timeFormatted}). وقت الوضوء والاستعداد.`,
            tag: `prayer-${next.nameArabic}`
          });
        }
      }
    };

    const interval = setInterval(checkPrayerReminders, 60000);
    checkPrayerReminders();

    return () => clearInterval(interval);
  }, [prayers]);

  // Pages that already have the new look bring their own header on phones.
  const hasNewLook = activeTab === 'TODAY' || activeTab === 'SECTIONS';

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-[#070a12] flex flex-col items-center justify-center text-slate-400 space-y-3">
        <Loader2 className="w-9 h-9 text-sky-400 animate-spin" />
        <p className="text-xs font-mono tracking-wider">جاري تحميل مَسار وقاعدة البيانات المحلية...</p>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen overflow-x-clip flex flex-col justify-between selection:bg-sky-500 selection:text-slate-950 ${
        hasNewLook ? 'arena look-sky' : 'bg-transparent text-slate-100 font-sans'
      }`}
    >
      {/* Offline Status Banner */}
      {!isOnline && !isOfflineBannerDismissed && (
        <div className="bg-amber-950/90 border-b border-amber-800/60 py-1.5 px-3.5 text-center text-xs font-bold text-amber-300 flex items-center justify-between shadow-md sticky top-0 z-50 backdrop-blur-md animate-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-2 mx-auto">
            <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>أنت تعمل أوفلاين.. جميع تعديلاتك محفوظة بأمان محلياً في المتصفح</span>
          </div>
          <button
            type="button"
            onClick={() => setIsOfflineBannerDismissed(true)}
            className="p-1 hover:bg-amber-900/60 text-amber-400 hover:text-amber-200 rounded-lg transition-colors cursor-pointer shrink-0"
            title="إخفاء التنبيه"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Responsive Top Header Navigation (Tablet & Desktop) */}
      <div className={hasNewLook ? 'hidden lg:contents font-sans' : 'contents'}>
        <HeaderNav />
      </div>

      {/* Shows the next prayer and step on every screen except Today, which already shows both */}
      {!hasNewLook && <DynamicIslandWidget />}

      {/* Main Responsive Container with Safe Area Clearance for Mobile Floating Dock */}
      <main className="flex-1 max-w-md sm:max-w-3xl lg:max-w-6xl w-full mx-auto px-3 sm:px-6 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
        <SectionSwitch />
        {activeTab === 'TODAY' && <SmartToday />}
        {activeTab === 'SECTIONS' && <SectionsHub />}
        {activeTab === 'GOALS' && <GoalsWorkspace />}
        {activeTab === 'UNIVERSITY' && <UniversityWorkspace />}
        {activeTab === 'LEARNING' && <LearningWorkspace />}
        {activeTab === 'CHALLENGES' && <ChallengesWorkspace />}
        {activeTab === 'SCHEDULE' && <WeeklyScheduleWorkspace />}
        {activeTab === 'FAITH' && <FaithWorkspace />}
        {activeTab === 'FITNESS' && <FitnessWorkspace />}
        {activeTab === 'BOOKS' && <BookLibrary />}
        {activeTab === 'FALCON' && <FalconWorkspace />}
        {(activeTab === 'JOURNAL' || activeTab === 'ANALYTICS') && (
          <div className="space-y-3 pb-24 pt-3">
            {/* Segmented Switcher between Journaling & Scientific Ladder Analytics */}
            <div className="apple-segmented-container grid grid-cols-2 text-xs font-bold max-w-md mx-auto">
              <button
                type="button"
                onClick={() => setActiveTab('JOURNAL')}
                className={`py-2 px-3 rounded-xl transition-all flex items-center justify-center gap-2 pressable cursor-pointer ${
                  activeTab === 'JOURNAL'
                    ? 'apple-pill-active'
                    : 'text-[#8e8e93] hover:text-white'
                }`}
              >
                <BookMarked className="w-4 h-4" />
                <span>اليوميات والتأمل</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ANALYTICS')}
                className={`py-2 px-3 rounded-xl transition-all flex items-center justify-center gap-2 pressable cursor-pointer ${
                  activeTab === 'ANALYTICS'
                    ? 'apple-pill-active'
                    : 'text-[#8e8e93] hover:text-white'
                }`}
              >
                <GraduationCap className="w-4 h-4" />
                <span>الرتب العلمية والأثر</span>
              </button>
            </div>

            {activeTab === 'JOURNAL' ? <JournalWorkspace /> : <AnalyticsView />}
          </div>
        )}
      </main>

      {/* Floating Root-Level Modals */}
      <QuickCaptureModal />

      <CloudSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setSyncModalOpen(false)}
      />

      <NotificationSettingsModal
        isOpen={isNotifModalOpen}
        onClose={() => setNotifModalOpen(false)}
      />

      {/* Bottom Navigation for Mobile */}
      <BottomNav />

      {/* Global Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-20 left-4 right-4 max-w-sm mx-auto z-50 apple-card border border-white/[0.12] text-white px-4 py-3 rounded-2xl shadow-2xl backdrop-blur-3xl text-xs font-bold text-center animate-in fade-in slide-in-from-bottom duration-150">
          {toastMessage}
        </div>
      )}
    </div>
  );
};
