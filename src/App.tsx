import React, { Component, ErrorInfo, ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { Auth } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { Assistant } from './pages/Assistant';
import { AiSettings } from './pages/AiSettings';
import { Finance } from './pages/Finance';
import { Budgets } from './pages/Budgets';
import { LegacySavingsRedirect, SavingsInvestments } from './pages/SavingsInvestments';
import { Tasks } from './pages/Tasks';
import { CalendarPage } from './pages/Calendar';
import { JournalPage } from './pages/Journal';
import { LegacyReportsRedirect } from './pages/Reports';
import { Settings } from './pages/Settings';
import { SelfDevelopment } from './pages/SelfDevelopment';
import { WeeklyReview } from './pages/WeeklyReview';

// Khởi tạo bộ nhớ đệm của React Query
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // Lưu cache 5 phút
      retry: 1,
    },
  },
});

export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error: Error, errorInfo: ErrorInfo) { console.error('Life OS UI error:', error, errorInfo); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 px-6 py-12 dark:bg-gray-900">
          <div role="alert" aria-live="assertive" className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-100 text-2xl dark:bg-indigo-900/40" aria-hidden="true">✨</div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Life OS gặp sự cố hiển thị</h1>
            <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">Dữ liệu của bạn không bị xóa. Hãy tải lại trang hoặc quay về Dashboard để tiếp tục.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-indigo-600 px-5 py-2 font-medium text-white hover:bg-indigo-700">Tải lại trang</button>
              <a href="/dashboard" className="rounded-lg border border-gray-300 px-5 py-2 font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">Về Dashboard</a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useApp();
  if (isLoading) return null;
  if (!isAuthenticated) return <Navigate to="/auth" replace />;
  return <Layout><ErrorBoundary>{children}</ErrorBoundary></Layout>;
}

function AppRoutes() {
  const { isAuthenticated, isLoading } = useApp();
  const location = useLocation();
  const recovery = new URLSearchParams(location.search).get('reset') === '1' || new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery';

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500">
        <div className="w-16 h-16 border-4 border-white border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-white font-medium text-lg">Đang tải và đồng bộ dữ liệu...</p>
        <p className="text-white/70 text-sm mt-2">Đang kết nối với Supabase...</p>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <Auth />} />
      <Route path="/auth" element={isAuthenticated && !recovery ? <Navigate to="/dashboard" replace /> : <Auth />} />
      <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
      <Route path="/assistant" element={<ProtectedRoute><Assistant /></ProtectedRoute>} />
      <Route path="/assistant/settings" element={<ProtectedRoute><AiSettings /></ProtectedRoute>} />
      <Route path="/ai-settings" element={<Navigate to="/assistant/settings" replace />} />
      <Route path="/finance" element={<ProtectedRoute><Finance /></ProtectedRoute>} />
      <Route path="/budgets" element={<ProtectedRoute><Budgets /></ProtectedRoute>} />
      <Route path="/goals" element={<ProtectedRoute><LegacySavingsRedirect /></ProtectedRoute>} />
      <Route path="/investments" element={<ProtectedRoute><SavingsInvestments /></ProtectedRoute>} />
      <Route path="/tasks" element={<ProtectedRoute><Tasks /></ProtectedRoute>} />
      <Route path="/calendar" element={<ProtectedRoute><CalendarPage /></ProtectedRoute>} />
      <Route path="/notes" element={<Navigate to="/journal" replace />} />
      <Route path="/journal" element={<ProtectedRoute><JournalPage /></ProtectedRoute>} />
      <Route path="/self-development" element={<ProtectedRoute><SelfDevelopment /></ProtectedRoute>} />
      <Route path="/weekly" element={<ProtectedRoute><WeeklyReview /></ProtectedRoute>} />
      <Route path="/reports" element={<ProtectedRoute><LegacyReportsRedirect /></ProtectedRoute>} />
      <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to={isAuthenticated ? "/dashboard" : "/auth"} replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppProvider>
          <ErrorBoundary>
            <AppRoutes />
          </ErrorBoundary>
        </AppProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
