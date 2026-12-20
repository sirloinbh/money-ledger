import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChartPie, FileText, Milestone, PiggyBank, TrendingUp, Wallet } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';

import { AppShell, type NavItem } from './components/layout/app-shell';
import { Skeleton } from './components/ui/skeleton';
import { Toaster } from './components/ui/sonner';
import { DayLogPage } from './day-log';
import { FirstRunGuide } from './first-run-guide';
import { addDueOnce } from './fixed-costs-api';
import type { Health } from './health';
import { DashboardIcon, DayLogIcon, SettingsIcon } from './lib/icons';
import { createQueryClient } from './lib/query';
import { saveTodayOnce } from './net-worth';
import { Page } from './page';
import {
  BackupSettings,
  DashboardPage,
  GoalsPage,
  KakaoSettings,
  LedgerPage,
  LevelPage,
  MockTradingPage,
  PortfolioPage,
  preloadPages,
  ReportPage,
  ReportsPage,
  SharePage,
} from './pages';
import { makeReportsOnce } from './reports-api';
import { searchContent } from './search-content';
import { AccountActions, SignInGate } from './sign-in';

// Every page URL lives here (central docs/directory-rules.md).
const pages = {
  dayLog: '/',
  dashboard: '/dashboard',
  ledger: '/ledger',
  portfolio: '/portfolio',
  goals: '/goals',
  mockTrading: '/mock-trading',
  reports: '/reports',
  // #425: the long-term goal as levels Lv0 to Lv11 (central module, project-standards#1268).
  level: '/level',
  settings: '/settings',
  // #1318 The phone share sheet opens here; it is not in the menu.
  share: '/share',
} as const;

// Main menu (LNB) items, in display order. #453: on a phone the first four are the bottom tabs and the rest open from
// the "More" tab.
const nav: NavItem[] = [
  { to: pages.dayLog, label: 'Day log', icon: DayLogIcon },
  { to: pages.ledger, label: 'Ledger', icon: Wallet },
  { to: pages.portfolio, label: 'Asset portfolio', icon: ChartPie },
  { to: pages.reports, label: 'Reports', icon: FileText },
  { to: pages.goals, label: 'Goals', icon: PiggyBank },
  { to: pages.mockTrading, label: 'Mock trading', icon: TrendingUp },
  { to: pages.dashboard, label: 'Dashboard', icon: DashboardIcon },
  { to: pages.level, label: 'Level', icon: Milestone },
  { to: pages.settings, label: 'Settings', icon: SettingsIcon },
];

/** An old address opens the Dashboard on that view and keeps the other parameters (?date=). */
function MovedTo({ view }: { view: string }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set('view', view);
  return <Navigate to={`${pages.dashboard}?${params.toString()}`} replace />;
}

function useHealth() {
  const [health, setHealth] = useState<Health>({ state: 'loading' });
  useEffect(() => {
    fetch('/api/health')
      .then(async (response) => {
        const data = (await response.json()) as { today?: string; error?: string };
        setHealth(
          response.ok && data.today
            ? { state: 'ok', today: data.today }
            : { state: 'error', message: data.error ?? 'Cannot check the server status' },
        );
      })
      .catch(() => setHealth({ state: 'error', message: 'Cannot connect to the server' }));
  }, []);
  return health;
}

// The effects below call /api, so they live inside the sign-in gate and run once the visitor is signed in.
function Workspace() {
  const health = useHealth();
  // Fetch the other pages' chunks once the first screen has settled.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 2000));
    idle(() => void preloadPages());
  }, []);
  // #49 Opening the app saves today's net worth once (decision 2026-11-10), whichever page opens first.
  // #43 It also adds the fixed-cost entries that are due (decision 2026-11-15), and #62 then saves the reports
  // of the weeks and months that have finished (decision 2026-11-16). #185 The server's daily job
  // (backend/src/daily-saves.ts) does the same three; these calls stay as the fallback and are safe to repeat.
  useEffect(() => {
    void saveTodayOnce();
    void addDueOnce();
    void makeReportsOnce();
  }, []);
  return (
    <>
      <AppShell
        appName="Ledger, Assets, Mock Trading"
        nav={nav}
        navigation="adaptive"
        actions={<AccountActions />}
        searchContent={searchContent}
      >
        <Suspense
          fallback={
            <div role="status" aria-label="Loading the page">
              <Skeleton className="h-40 w-full" />
            </div>
          }
        >
          <Routes>
            <Route path={pages.dayLog} element={<DayLogPage health={health} />} />
            {/* #398 The Week and 12 weeks pages are views of the Dashboard. */}
            <Route path="/week" element={<MovedTo view="week" />} />
            <Route path="/12-weeks" element={<MovedTo view="12weeks" />} />
            <Route path={pages.dashboard} element={<DashboardPage health={health} />} />
            <Route path={pages.ledger} element={<LedgerPage health={health} />} />
            <Route path={pages.portfolio} element={<PortfolioPage health={health} />} />
            <Route path={pages.goals} element={<GoalsPage health={health} />} />
            <Route path={pages.mockTrading} element={<MockTradingPage health={health} />} />
            <Route path={pages.reports} element={<ReportsPage health={health} />} />
            <Route path={`${pages.reports}/:id`} element={<ReportPage health={health} />} />
            {/* #425 LevelPage renders its own header, so it is not wrapped in Page. */}
            <Route path={pages.level} element={<LevelPage goal="Assets and income" />} />
            <Route
              path={pages.settings}
              element={
                <Page title="Settings" health={health}>
                  <KakaoSettings />
                  <BackupSettings />
                </Page>
              }
            />
            <Route path={pages.share} element={<SharePage health={health} />} />
            <Route path="*" element={<Navigate to={pages.dayLog} replace />} />
          </Routes>
        </Suspense>
      </AppShell>
      <Toaster />
    </>
  );
}

/** `queryClient` is for tests that start with their own client; the app makes its own (#213). */
export function App({ queryClient: given }: { queryClient?: QueryClient } = {}) {
  // One query client for the app's lifetime (kept in state, so a re-render does not drop the cache).
  const [queryClient] = useState(() => given ?? createQueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SignInGate>
          <FirstRunGuide>
            <Workspace />
          </FirstRunGuide>
        </SignInGate>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
