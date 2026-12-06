import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, MoreHorizontal, Plus, Share2, Trash2 } from "lucide-react";
import { CONNECTION_STATUSES, CONTENT_LANGUAGES, PLATFORMS, PROFILE_STATUSES, type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, PLATFORM_LABELS, t } from "@/lib/i18n";
import { PageHeader, SectionHeading } from "@/components/data/PageHeader";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { ModeBadge } from "@/components/data/ModeBadge";
import { Notice } from "@/components/data/Notice";
import { DateText } from "@/components/data/Text";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PlatformMark, isHumanOnly, platformLabel } from "@/components/social/PlatformMark";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiDelete, apiGet, apiPost, downloadCsv } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useIntegrationStatus, useUserOptions } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { ProfileFormDialog } from "./ProfileFormDialog";
import { ProfileSheet } from "./ProfileSheet";
import type { MetaAccount, SocialProfile } from "./types";

const OAUTH_ERRORS: Record<string, string> = {
  not_configured: t("The Meta app is not configured on the server."),
  invalid_state: t("The sign-in link expired or was opened by another user. Start again."),
  forbidden: t("Your role cannot connect profiles."),
  connection_failed: t("Meta did not complete the connection. Try again."),
};

export default function SocialProfilesPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const status = useIntegrationStatus();
  const users = useUserOptions();
  const metaLive = status.data?.meta.mode === "live";
  const list = useListQuery<SocialProfile>("/social-profiles");
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<SocialProfile | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<SocialProfile | null>(null);

  // Result of the official Facebook Login redirect.
  useEffect(() => {
    const result = searchParams.get("meta");
    if (!result) return;
    if (result === "connected") notifySuccess(t("Meta connected"), t("{count} Page/Instagram assets are available to link.", { count: searchParams.get("count") ?? "0" }));
    else notifyError(new Error(OAUTH_ERRORS[searchParams.get("reason") ?? ""] ?? searchParams.get("reason") ?? t("Connection cancelled")), t("Meta connection failed"));
    const next = new URLSearchParams(searchParams);
    next.delete("meta");
    next.delete("count");
    next.delete("reason");
    setSearchParams(next, { replace: true });
    void qc.invalidateQueries({ queryKey: ["meta-accounts"] });
  }, [searchParams, setSearchParams, qc]);

  const connect = useMutation({
    mutationFn: () => apiPost<{ url: string }>("/integrations/meta/oauth/start", { redirect_after: "/social-profiles" }),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (e) => notifyError(e, t("Could not start Facebook Login")),
  });

  const remove = useMutation({
    mutationFn: (p: SocialProfile) => apiDelete<{ deleted?: boolean; archived?: boolean }>(`/social-profiles/${p.id}`),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["/social-profiles"] });
      notifySuccess(r.archived ? t("Profile archived") : t("Profile deleted"), r.archived ? t("It has posting or metrics history, so it was archived instead of deleted.") : undefined);
      setDeleting(null);
    },
    onError: (e) => notifyError(e, t("Could not delete the profile")),
  });

  const columns: Column<SocialProfile>[] = [
    {
      key: "profile",
      header: t("Profile"),
      sortKey: "display_name",
      cell: (p) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <PlatformMark platform={p.platform} />
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{p.display_name}</div>
            <div className="truncate text-[11.5px] text-muted-foreground">{platformLabel(p.platform)}</div>
          </div>
        </div>
      ),
    },
    { key: "owner", header: t("Account owner"), cell: (p) => <span className="text-muted-foreground">{p.account_owner}</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    {
      key: "lang",
      header: t("Language"),
      cell: (p) => LANGUAGE_LABELS[p.preferred_language as CustomerLanguage] ?? p.preferred_language,
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    {
      key: "community",
      header: t("Target community"),
      cell: (p) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{p.target_community ?? "—"}</span>,
      className: "hidden xl:table-cell",
      headerClassName: "hidden xl:table-cell",
    },
    { key: "operator", header: t("Operator"), cell: (p) => p.assigned_operator_name ?? <span className="text-subtle">{t("Unassigned")}</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    {
      key: "connection",
      header: t("Connection"),
      sortKey: "connection_status",
      cell: (p) =>
        isHumanOnly(p.platform) ? (
          <Badge tone="brand">{t("Human-operated only")}</Badge>
        ) : (
          <StatusBadge status={p.connection_status} label={p.connection_status === "manual" ? t("Manual") : undefined} />
        ),
    },
    { key: "status", header: t("Status"), cell: (p) => <StatusBadge status={p.status} />, className: "hidden sm:table-cell", headerClassName: "hidden sm:table-cell" },
    { key: "updated", header: t("Updated"), sortKey: "updated_at", cell: (p) => <DateText value={p.updated_at} relative className="text-muted-foreground" />, className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell" },
    {
      key: "actions",
      header: <span className="sr-only">{t("Actions")}</span>,
      className: "w-10 text-right",
      cell: (p) =>
        can("profiles:write") ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("Actions for {name}", { name: p.display_name })} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onSelect={() => setSelected(p.id)}>{t("Open")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setEditing(p)}>{t("Edit")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setDeleting(p)}>
                <Trash2 /> {t("Delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null,
    },
  ];

  const p = list.params;
  const filtersActive = ["q", "platform", "connection_status", "preferred_language", "status", "assigned_operator_id"].some((k) => !!p[k]);

  return (
    <>
      <PageHeader
        eyebrow={t("Social")}
        title={t("Social profiles")}
        description={t("Every account the studio posts from, who owns it, and how it is operated.")}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() =>
                void downloadCsv("/social-profiles/export.csv", { ...p, page: undefined, page_size: undefined }, "social-profiles.csv").catch((e) => notifyError(e, t("Export failed")))
              }
            >
              <Download /> {t("Export CSV")}
            </Button>
            {can("profiles:connect") && metaLive && (
              <Button variant="outline" onClick={() => connect.mutate()} loading={connect.isPending}>
                {t("Connect with Facebook Login")}
              </Button>
            )}
            {can("profiles:write") && (
              <Button onClick={() => setEditing(null)}>
                <Plus /> {t("Add profile")}
              </Button>
            )}
          </>
        }
      />

      <div className="space-y-4">
        {status.data && !metaLive && (
          <Notice tone="warning" title={t("Manual mode")}>
            {t("Meta app not configured - profiles are managed manually; nothing is posted automatically.")}
          </Notice>
        )}
        <Notice tone="policy">
          {t(
            "Personal Facebook and Instagram profiles are human-operated only: the hub never sends friend requests, messages or posts from them. Business accounts connect only through official Facebook Login — passwords and session cookies are never stored.",
          )}
        </Notice>

        <FilterBar
          q={p.q}
          onQueryChange={(v) => list.setParam("q", v)}
          searchPlaceholder={t("Search name, owner, community…")}
          onReset={filtersActive ? list.reset : undefined}
          filters={[
            { key: "platform", label: t("platforms"), value: p.platform, options: enumOptions(PLATFORMS, PLATFORM_LABELS), onChange: (v) => list.setParam("platform", v) },
            {
              key: "connection_status",
              label: t("connections"),
              value: p.connection_status,
              options: enumOptions(CONNECTION_STATUSES),
              onChange: (v) => list.setParam("connection_status", v),
            },
            {
              key: "preferred_language",
              label: t("languages"),
              value: p.preferred_language,
              options: enumOptions(CONTENT_LANGUAGES, LANGUAGE_LABELS),
              onChange: (v) => list.setParam("preferred_language", v),
            },
            {
              key: "assigned_operator_id",
              label: t("operators"),
              value: p.assigned_operator_id,
              options: [{ value: "me", label: t("Assigned to me") }, ...(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name }))],
              onChange: (v) => list.setParam("assigned_operator_id", v),
            },
            { key: "status", label: t("statuses"), value: p.status, options: enumOptions(PROFILE_STATUSES), onChange: (v) => list.setParam("status", v) },
          ]}
        />

        <DataTable
          columns={columns}
          rows={list.rows}
          rowKey={(r) => r.id}
          loading={list.isLoading}
          onRowClick={(r) => setSelected(r.id)}
          selectedKey={selected ?? undefined}
          sort={p.sort}
          order={p.order as "asc" | "desc" | undefined}
          onSortChange={(sort, order) => list.setParams({ sort, order })}
          empty={
            <EmptyState
              icon={<Share2 />}
              title={filtersActive ? t("No profiles match these filters") : t("No social profiles yet")}
              description={filtersActive ? t("Clear the filters to see every profile.") : t("Add the studio's Page, Instagram and the personal profiles of staff who post for the studio.")}
              action={
                !filtersActive && can("profiles:write") ? (
                  <Button onClick={() => setEditing(null)}>
                    <Plus /> {t("Add profile")}
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}

        <MetaAccounts metaLive={metaLive} onConnect={() => connect.mutate()} connecting={connect.isPending} />
      </div>

      <ProfileSheet profileId={selected} onOpenChange={(o) => !o && setSelected(null)} onEdit={(prof) => setEditing(prof)} onConnectMeta={() => connect.mutate()} />
      <ProfileFormDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} profile={editing ?? null} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("Delete {name}?", { name: deleting?.display_name ?? t("profile") })}
        description={t("Profiles with posting, metrics or inbox history are archived instead, so the record stays auditable.")}
        confirmLabel={t("Delete")}
        destructive
        onConfirm={() => deleting && remove.mutateAsync(deleting)}
      />
    </>
  );
}

function MetaAccounts({ metaLive, onConnect, connecting }: { metaLive: boolean; onConnect: () => void; connecting: boolean }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ["meta-accounts"], queryFn: () => apiGet<MetaAccount[]>("/integrations/meta/accounts") });
  const [removing, setRemoving] = useState<MetaAccount | null>(null);
  const remove = useMutation({
    mutationFn: (a: MetaAccount) => apiDelete(`/integrations/meta/accounts/${a.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["meta-accounts"] });
      void qc.invalidateQueries({ queryKey: ["/social-profiles"] });
      notifySuccess(t("Connected asset removed"), t("Its stored token was deleted. Linked profiles were marked revoked."));
      setRemoving(null);
    },
    onError: (e) => notifyError(e, t("Could not remove the asset")),
  });
  const rows = accounts.data ?? [];
  if (!metaLive && rows.length === 0) return null;

  return (
    <section className="pt-4">
      <SectionHeading
        title={
          <span className="flex items-center gap-2">
            {t("Connected Meta assets")} <ModeBadge mode={metaLive ? "live" : "not_configured"} />
          </span>
        }
        action={
          can("profiles:connect") && metaLive ? (
            <Button variant="ghost" size="sm" onClick={onConnect} loading={connecting}>
              {t("Refresh access")}
            </Button>
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("No Pages or Instagram professional accounts have been authorized yet.")}</p>
      ) : (
        <div className="rounded-md border border-border bg-surface">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Asset")}</TableHead>
                <TableHead>{t("Type")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("Permissions")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead className="text-right">{t("Linked profiles")}</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <div className="font-medium">{a.name}</div>
                    {a.username && <div className="text-[11.5px] text-muted-foreground">@{a.username}</div>}
                  </TableCell>
                  <TableCell>{platformLabel(a.asset_type)}</TableCell>
                  <TableCell className="hidden max-w-80 md:table-cell">
                    <span className="line-clamp-2 text-[11.5px] text-muted-foreground">{a.scopes.join(", ") || "—"}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={a.status} />
                    {a.last_error && <div className="mt-0.5 max-w-56 truncate text-[11px] text-danger" title={a.last_error}>{a.last_error}</div>}
                  </TableCell>
                  <TableCell className="num text-right">{a.linked_profiles}</TableCell>
                  <TableCell className="text-right">
                    {can("profiles:connect") && (
                      <Button variant="ghost" size="icon-sm" aria-label={t("Remove {item}", { item: a.name })} onClick={() => setRemoving(a)}>
                        <Trash2 />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t("Remove {name}?", { name: removing?.name ?? t("asset") })}
        description={t("The encrypted access token is deleted and linked profiles are marked revoked. You can reconnect later with Facebook Login.")}
        confirmLabel={t("Remove")}
        destructive
        onConfirm={() => removing && remove.mutateAsync(removing)}
      />
    </section>
  );
}
