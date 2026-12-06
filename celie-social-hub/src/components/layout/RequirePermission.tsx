import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import type { Permission } from "@shared/permissions";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { EmptyState } from "@/components/data/EmptyState";

export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(permission)) {
    return (
      <EmptyState
        className="py-24"
        icon={<Lock />}
        title={t("You don't have access to this page")}
        description={t("Ask an administrator for the \"{permission}\" permission if you need it.", { permission })}
      />
    );
  }
  return <>{children}</>;
}
