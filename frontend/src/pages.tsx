import { lazyPage } from './lib/lazy-page';

// #450: each page is its own chunk; the start page stays in the entry bundle. The app preloads the rest when the browser is idle.
export const BackupSettings = lazyPage(() => import('./backup').then((m) => m.BackupSettings));
export const DashboardPage = lazyPage(() => import('./dashboard').then((m) => m.DashboardPage));
export const GoalsPage = lazyPage(() => import('./goals').then((m) => m.GoalsPage));
export const KakaoSettings = lazyPage(() =>
  import('./kakao-settings').then((m) => m.KakaoSettings),
);
export const LedgerPage = lazyPage(() => import('./ledger').then((m) => m.LedgerPage));
export const LevelPage = lazyPage(() => import('./level/level-page').then((m) => m.LevelPage));
export const MockTradingPage = lazyPage(() =>
  import('./mock-trading').then((m) => m.MockTradingPage),
);
export const PortfolioPage = lazyPage(() => import('./portfolio').then((m) => m.PortfolioPage));
export const SharePage = lazyPage(() => import('./share').then((m) => m.SharePage));
export const ReportPage = lazyPage(() => import('./reports').then((m) => m.ReportPage));
export const ReportsPage = lazyPage(() => import('./reports').then((m) => m.ReportsPage));

const all = [
  BackupSettings,
  DashboardPage,
  GoalsPage,
  KakaoSettings,
  LedgerPage,
  LevelPage,
  MockTradingPage,
  PortfolioPage,
  ReportPage,
  ReportsPage,
  SharePage,
];

/** Loads every page chunk; a failure is ignored here because the page itself retries when it is opened. */
export const preloadPages = () => Promise.allSettled(all.map((page) => page.preload()));
