import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import type { Permission } from "@shared/permissions";
import { useAuth } from "@/lib/auth";
import { EmptyState } from "@/components/data/EmptyState";

export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(permission)) {
    return (
      <EmptyState
        className="py-24"
        icon={<Lock />}
        title="You don't have access to this page"
        description={`Ask an administrator for the "${permission}" permission if you need it.`}
      />
    );
  }
  return <>{children}</>;
}
