import { AppProvider, useApp } from '@/context/AppContext';
import { AuthScreen } from '@/components/AuthScreen';
import { Layout } from '@/components/Layout';
import { DiscoverPage } from '@/pages/DiscoverPage';
import { AskAiPage } from '@/pages/AskAiPage';
import { ScanPage } from '@/pages/ScanPage';
import { ReservationsPage } from '@/pages/ReservationsPage';
import { DiaryPage } from '@/pages/DiaryPage';
import { TastePage } from '@/pages/TastePage';

function AppContent() {
  const { authLoading, user, activeTab, t } = useApp();

  if (authLoading) {
    return (
      <div
        className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4"
        style={{ backgroundColor: 'var(--canvas)', color: 'var(--ink)' }}
      >
        <div
          className="flex h-12 w-12 items-center justify-center rounded-xl font-serif-display text-2xl font-bold"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-ink)' }}
          aria-hidden="true"
        >
          旨
        </div>
        <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
          {t.common.loading}
        </p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <Layout>
      {activeTab === 'discover' && <DiscoverPage />}
      {activeTab === 'ask' && <AskAiPage />}
      {activeTab === 'scan' && <ScanPage />}
      {activeTab === 'reservations' && <ReservationsPage />}
      {activeTab === 'diary' && <DiaryPage />}
      {activeTab === 'taste' && <TastePage />}
    </Layout>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
