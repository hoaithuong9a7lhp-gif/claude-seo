import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, MoreHorizontal, Plus, UsersRound } from "lucide-react";
import { PageHeader } from "@/components/data/PageHeader";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { DateText } from "@/components/data/Text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useListQuery } from "@/hooks/useListQuery";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notifyError, notifySuccess } from "@/lib/notify";
import { ROLES_KEY, RolesPanel } from "./RolesPanel";
import { TemporaryPasswordDialog, UserFormDialog } from "./UserDialogs";
import { isLocked, type AdminUser, type Branch, type Role } from "./types";

export default function UsersPage() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") === "roles" ? "roles" : "users";
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Users & roles"
        description="Who can sign in to the hub and what each role may do. Every change here is recorded in the audit log."
      />
      <Tabs value={tab} onValueChange={(v) => setSp(v === "users" ? {} : { tab: v }, { replace: true })} className="mb-5">
        <TabsList>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="roles">Roles & permissions</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "users" ? <UsersPanel /> : <RolesPanel />}
    </>
  );
}

function UsersPanel() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const list = useListQuery<AdminUser>("/users", { pageSize: 50 });
  const p = list.params;
  const roles = useQuery({ queryKey: ROLES_KEY, queryFn: () => apiGet<Role[]>("/roles") });
  const branches = useQuery({ queryKey: ["/branches"], queryFn: () => apiGet<Branch[]>("/branches"), staleTime: 5 * 60_000 });
  const [editing, setEditing] = useState<AdminUser | "new" | null>(null);
  const [resetting, setResetting] = useState<AdminUser | null>(null);
  const [toggling, setToggling] = useState<AdminUser | null>(null);
  const [temp, setTemp] = useState<{ name: string; email: string; password: string } | null>(null);
  const iAmOwner = me?.user.role_id === "owner";

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["/users"] });
    void qc.invalidateQueries({ queryKey: ROLES_KEY });
    void qc.invalidateQueries({ queryKey: ["users", "options"] });
  };

  const reset = useMutation({
    mutationFn: (u: AdminUser) => apiPost<{ temporary_password: string }>(`/users/${u.id}/reset-password`),
    onSuccess: (r, u) => {
      setTemp({ name: u.display_name, email: u.email, password: r.temporary_password });
      refresh();
    },
    onError: (e) => notifyError(e, "Could not reset the password"),
  });
  const toggleStatus = useMutation({
    mutationFn: (u: AdminUser) => apiPatch(`/users/${u.id}`, { status: u.status === "active" ? "disabled" : "active" }),
    onSuccess: (_r, u) => {
      notifySuccess(u.status === "active" ? "User disabled" : "User re-enabled", u.status === "active" ? "Their active sessions were signed out." : undefined);
      refresh();
    },
    onError: (e) => notifyError(e, "Could not update the user"),
  });

  const canTouch = (u: AdminUser) => u.role_id !== "owner" || iAmOwner;
  const filtersActive = ["q", "status", "role_id"].some((k) => !!p[k]);

  const columns: Column<AdminUser>[] = [
    {
      key: "name",
      header: "Name",
      sortKey: "display_name",
      cell: (u) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium">{u.display_name}</span>
            {u.id === me?.user.id && <Badge tone="muted">You</Badge>}
          </div>
          <div className="truncate text-[11.5px] text-muted-foreground">{u.email}</div>
        </div>
      ),
    },
    { key: "role", header: "Role", cell: (u) => u.role_name },
    { key: "branch", header: "Branch", cell: (u) => <span className="text-muted-foreground">{u.branch_name ?? "All branches"}</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    {
      key: "status",
      header: "Status",
      cell: (u) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge status={u.status} />
          {isLocked(u) && <StatusBadge status="blocked" label="Locked" />}
          {!!u.must_change_password && u.status === "active" && <Badge tone="warning">Temporary password</Badge>}
        </div>
      ),
    },
    { key: "last_login", header: "Last sign-in", sortKey: "last_login_at", cell: (u) => <DateText value={u.last_login_at} relative className="text-muted-foreground" />, className: "hidden sm:table-cell", headerClassName: "hidden sm:table-cell" },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      cell: (u) =>
        canTouch(u) ? (
          <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.display_name}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(u)}>Edit</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setResetting(u)}>Reset password…</DropdownMenuItem>
                {u.id !== me?.user.id && (
                  <DropdownMenuItem className={u.status === "active" ? "text-danger" : undefined} onSelect={() => setToggling(u)}>
                    {u.status === "active" ? "Disable…" : "Re-enable"}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <FilterBar
        q={p.q}
        onQueryChange={(v) => list.setParam("q", v)}
        searchPlaceholder="Search name or email…"
        onReset={filtersActive ? () => list.setParams({ q: undefined, status: undefined, role_id: undefined }) : undefined}
        filters={[
          { key: "role_id", label: "roles", value: p.role_id, options: (roles.data ?? []).map((r) => ({ value: r.id, label: r.name })), onChange: (v) => list.setParam("role_id", v) },
          {
            key: "status",
            label: "statuses",
            value: p.status,
            options: [
              { value: "active", label: "Active" },
              { value: "disabled", label: "Disabled" },
            ],
            onChange: (v) => list.setParam("status", v),
          },
        ]}
      >
        <Button onClick={() => setEditing("new")}>
          <Plus /> Add user
        </Button>
      </FilterBar>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(u) => u.id}
        loading={list.isLoading}
        onRowClick={(u) => canTouch(u) && setEditing(u)}
        sort={p.sort}
        order={p.order as "asc" | "desc" | undefined}
        onSortChange={(sort, order) => list.setParams({ sort, order })}
        empty={<EmptyState icon={<UsersRound />} title={filtersActive ? "No users match" : "No users yet"} />}
      />
      {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}

      <UserFormDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        user={editing === "new" ? null : editing}
        roles={roles.data ?? []}
        branches={branches.data ?? []}
        onCreated={(r) => {
          setTemp({ name: r.user.display_name, email: r.user.email, password: r.temporary_password });
          refresh();
        }}
        onSaved={refresh}
      />
      <ConfirmDialog
        open={!!resetting}
        onOpenChange={(o) => !o && setResetting(null)}
        title={`Reset the password for ${resetting?.display_name ?? ""}?`}
        description="Their current password stops working and they are signed out everywhere. You will see a new temporary password once."
        confirmLabel="Reset password"
        onConfirm={() => (resetting ? reset.mutateAsync(resetting) : undefined)}
      >
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <KeyRound className="size-3.5" /> Use this when someone forgets their password or leaves a shared device signed in.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={!!toggling}
        onOpenChange={(o) => !o && setToggling(null)}
        title={toggling?.status === "active" ? `Disable ${toggling.display_name}?` : `Re-enable ${toggling?.display_name ?? ""}?`}
        description={
          toggling?.status === "active"
            ? "They are signed out immediately and cannot sign in again. Their history and audit trail are kept."
            : "They can sign in again with their existing password."
        }
        confirmLabel={toggling?.status === "active" ? "Disable user" : "Re-enable user"}
        destructive={toggling?.status === "active"}
        onConfirm={() => (toggling ? toggleStatus.mutateAsync(toggling) : undefined)}
      />
      <TemporaryPasswordDialog value={temp} onClose={() => setTemp(null)} />
    </div>
  );
}
