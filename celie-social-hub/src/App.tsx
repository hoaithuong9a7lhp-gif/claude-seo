import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Permission } from "@shared/permissions";
import { ApiError } from "@/lib/api";
import { AuthProvider, FullScreenLoader, RequireAuth } from "@/lib/auth";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/layout/AppShell";
import { RequirePermission } from "@/components/layout/RequirePermission";
import { Skeleton } from "@/components/ui/skeleton";

const LoginPage = lazy(() => import("@/pages/login"));
const ChangePasswordPage = lazy(() => import("@/pages/change-password"));
const DashboardPage = lazy(() => import("@/pages/dashboard"));
const AnalyticsPage = lazy(() => import("@/pages/analytics"));
const SocialProfilesPage = lazy(() => import("@/pages/social-profiles"));
const ContentListPage = lazy(() => import("@/pages/content"));
const ContentEditorPage = lazy(() => import("@/pages/content/editor"));
const MediaPage = lazy(() => import("@/pages/media"));
const CalendarPage = lazy(() => import("@/pages/calendar"));
const CommunityPage = lazy(() => import("@/pages/community"));
const CustomersPage = lazy(() => import("@/pages/customers"));
const CustomerDetailPage = lazy(() => import("@/pages/customers/detail"));
const CreatorsPage = lazy(() => import("@/pages/creators"));
const TasksPage = lazy(() => import("@/pages/tasks"));
const CampaignsPage = lazy(() => import("@/pages/campaigns"));
const CampaignDetailPage = lazy(() => import("@/pages/campaigns/detail"));
const CashbackPage = lazy(() => import("@/pages/cashback"));
const BookingsPage = lazy(() => import("@/pages/bookings"));
const UsersPage = lazy(() => import("@/pages/users"));
const AuditLogsPage = lazy(() => import("@/pages/audit-logs"));
const SettingsPage = lazy(() => import("@/pages/settings"));
const NotFoundPage = lazy(() => import("@/pages/not-found"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

function PageFallback() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-8 w-72" />
      <Skeleton className="mt-6 h-64 w-full" />
    </div>
  );
}

function guarded(permission: Permission, node: ReactNode) {
  return (
    <RequirePermission permission={permission}>
      <Suspense fallback={<PageFallback />}>{node}</Suspense>
    </RequirePermission>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={250}>
        <BrowserRouter>
          <AuthProvider>
            <Suspense fallback={<FullScreenLoader />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/change-password"
                  element={
                    <RequireAuth>
                      <ChangePasswordPage />
                    </RequireAuth>
                  }
                />
                <Route
                  element={
                    <RequireAuth>
                      <AppShell />
                    </RequireAuth>
                  }
                >
                  <Route index element={guarded("dashboard:view", <DashboardPage />)} />
                  <Route path="analytics" element={guarded("analytics:read", <AnalyticsPage />)} />
                  <Route path="social-profiles" element={guarded("profiles:read", <SocialProfilesPage />)} />
                  <Route path="content" element={guarded("content:read", <ContentListPage />)} />
                  <Route path="content/:id" element={guarded("content:read", <ContentEditorPage />)} />
                  <Route path="media" element={guarded("media:read", <MediaPage />)} />
                  <Route path="calendar" element={guarded("calendar:read", <CalendarPage />)} />
                  <Route path="community" element={guarded("community:read", <CommunityPage />)} />
                  <Route path="customers/local" element={guarded("customers:read", <CustomersPage key="local" customerType="local" />)} />
                  <Route path="customers/international" element={guarded("customers:read", <CustomersPage key="international" customerType="international" />)} />
                  <Route path="customers/:id" element={guarded("customers:read", <CustomerDetailPage />)} />
                  <Route path="creators" element={guarded("creators:read", <CreatorsPage />)} />
                  <Route path="tasks" element={guarded("tasks:read", <TasksPage />)} />
                  <Route path="campaigns" element={guarded("campaigns:read", <CampaignsPage />)} />
                  <Route path="campaigns/:id" element={guarded("campaigns:read", <CampaignDetailPage />)} />
                  <Route path="cashback" element={guarded("cashback:read", <CashbackPage />)} />
                  <Route path="bookings" element={guarded("bookings:read", <BookingsPage />)} />
                  <Route path="users" element={guarded("users:manage", <UsersPage />)} />
                  <Route path="audit-logs" element={guarded("audit:read", <AuditLogsPage />)} />
                  <Route path="settings" element={guarded("settings:read", <SettingsPage />)} />
                  <Route
                    path="*"
                    element={
                      <Suspense fallback={<PageFallback />}>
                        <NotFoundPage />
                      </Suspense>
                    }
                  />
                </Route>
              </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
