import { useQuery } from "@tanstack/react-query";
import { apiGet } from "./api";

export type IntegrationMode = "live" | "mock" | "not_configured";

export interface IntegrationInfo {
  mode: IntegrationMode;
  detail?: string;
  provider?: string;
  model?: string;
}

export interface IntegrationStatus {
  meta: IntegrationInfo;
  ai: IntegrationInfo;
  storage: IntegrationInfo;
  queue: IntegrationInfo;
}

export function useIntegrationStatus() {
  return useQuery({
    queryKey: ["integrations", "status"],
    queryFn: () => apiGet<IntegrationStatus>("/integrations/status"),
    staleTime: 5 * 60_000,
  });
}

export interface UserOption {
  id: string;
  display_name: string;
  role_id: string;
}

export function useUserOptions() {
  return useQuery({
    queryKey: ["users", "options"],
    queryFn: () => apiGet<UserOption[]>("/users/options"),
    staleTime: 5 * 60_000,
  });
}
