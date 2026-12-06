import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { t } from "./i18n";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router-dom";
import type { Permission } from "@shared/permissions";
import { ApiError, apiGet, apiPost } from "./api";

export interface MeUser {
  id: string;
  email: string;
  display_name: string;
  role_id: string;
  role_name: string;
  branch_id: string | null;
  must_change_password: boolean;
}

export interface Me {
  user: MeUser;
  permissions: string[];
  branch: { id: string; code: string; name: string; status: string } | null;
  environment: string;
}

interface AuthContextValue {
  me: Me | null;
  loading: boolean;
  can: (permission: Permission) => boolean;
  canAny: (...permissions: Permission[]) => boolean;
  login: (email: string, password: string) => Promise<Me>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ME_KEY = ["auth", "me"] as const;

/**
 * Drops every cached query from the previous session, then sets the signed-in user.
 * (queryClient.clear() would also remove the "me" query that the provider's observer is attached to,
 * so the provider would keep showing the old value until something else re-rendered it.)
 */
function resetCache(qc: QueryClient, me: Me | null) {
  void qc.cancelQueries();
  qc.removeQueries({ predicate: (q) => !(q.queryKey[0] === ME_KEY[0] && q.queryKey[1] === ME_KEY[1]) });
  qc.setQueryData(ME_KEY, me);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const query = useQuery<Me | null>({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await apiGet<Me>("/auth/me", undefined, { noAuthRedirect: true });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const me = query.data ?? null;

  const can = useCallback((p: Permission) => !!me?.permissions.includes(p), [me]);
  const canAny = useCallback((...ps: Permission[]) => ps.some((p) => !!me?.permissions.includes(p)), [me]);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await apiPost<Me>("/auth/login", { email, password });
      resetCache(qc, data);
      return data;
    },
    [qc],
  );

  const logout = useCallback(async () => {
    try {
      await apiPost("/auth/logout");
    } finally {
      resetCache(qc, null);
    }
  }, [qc]);

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ME_KEY });
  }, [qc]);

  const value = useMemo<AuthContextValue>(
    () => ({ me, loading: query.isLoading, can, canAny, login, logout, refresh }),
    [me, query.isLoading, can, canAny, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>"); // i18n-ignore
  return ctx;
}

export function FullScreenLoader({ label = t("Loading") }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3">
        <span className="display text-3xl italic text-cherry">Celie</span>
        <span className="eyebrow animate-pulse">{label}…</span>
      </div>
    </div>
  );
}

/** Route guard: requires a session; forces the password change flow when flagged. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (me.user.must_change_password && location.pathname !== "/change-password") return <Navigate to="/change-password" replace />;
  return <>{children}</>;
}
