import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { FormField } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { humanize, t, tn, tServer } from "@/lib/i18n";
import type { PermissionCatalog, Role } from "./types";

export const ROLES_KEY = ["/roles"] as const;

function grouped(catalog: PermissionCatalog) {
  return catalog.groups.map((g) => ({ ...g, permissions: Object.keys(catalog.permissions).filter((p) => p.split(":")[0] === g.prefix) }));
}

export function RolesPanel() {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ROLES_KEY, queryFn: () => apiGet<Role[]>("/roles") });
  const catalog = useQuery({ queryKey: ["/permissions"], queryFn: () => apiGet<PermissionCatalog>("/permissions"), staleTime: Infinity });
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);

  const remove = useMutation({
    mutationFn: (r: Role) => apiDelete(`/roles/${r.id}`),
    onSuccess: () => {
      notifySuccess(t("Role deleted"));
      void qc.invalidateQueries({ queryKey: ROLES_KEY });
    },
    onError: (e) => notifyError(e, t("Could not delete the role")),
  });

  if (roles.isLoading || catalog.isLoading || !roles.data || !catalog.data) return <Skeleton className="h-96 w-full" />;
  const groups = grouped(catalog.data);
  const list = roles.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-2 text-sm text-muted-foreground">
          <p>{t("System roles are defined in code and cannot be edited, so they stay consistent across branches. Create a custom role to grant a different set of permissions.")}</p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <Plus /> {t("Custom role")}
        </Button>
      </div>
      <Notice tone="policy" title={t("Separation of duties")}>
        {t("Approving cashback and paying cashback are separate permissions. Even someone who holds both can never pay a payout they approved. Revealing a contact detail always requires a reason and is written to the audit log.")}
      </Notice>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-[12.5px]">
          <caption className="sr-only">{t("Permissions granted to each role")}</caption>
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-border-strong">
              <th scope="col" className="w-[17rem] px-3 py-2 text-left font-medium text-muted-foreground">
                {t("Permission")}
              </th>
              {list.map((r) => (
                <th key={r.id} scope="col" className="px-2 py-2 text-center align-bottom font-medium">
                  <div className="flex flex-col items-center gap-1">
                    <span className="leading-tight">{tServer(r.name)}</span>
                    <span className="text-[10.5px] font-normal text-muted-foreground">
                      {tn(r.user_count, "{n} user", "{n} users")}
                    </span>
                    {r.is_system ? (
                      <Lock className="size-3 text-subtle" aria-label={t("System role")} />
                    ) : (
                      <span className="flex gap-0.5">
                        <Button variant="ghost" size="icon-sm" className="size-6" aria-label={t("Edit {name}", { name: r.name })} onClick={() => setEditing(r)}>
                          <Pencil className="!size-3" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" className="size-6" aria-label={t("Delete {name}", { name: r.name })} onClick={() => setDeleting(r)}>
                          <Trash2 className="!size-3" />
                        </Button>
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <PermissionGroupRows key={g.prefix} label={g.label} permissions={g.permissions} catalog={catalog.data} roles={list} />
            ))}
          </tbody>
        </table>
      </Card>

      <RoleDialog
        open={editing !== null}
        role={editing === "new" ? null : editing}
        catalog={catalog.data}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void qc.invalidateQueries({ queryKey: ROLES_KEY });
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("Delete the {name} role?", { name: deleting?.name ?? "" })}
        description={deleting && deleting.user_count > 0 ? t("Reassign its users to another role first.") : t("This cannot be undone.")}
        confirmLabel={t("Delete role")}
        destructive
        onConfirm={() => (deleting ? remove.mutateAsync(deleting) : undefined)}
      />
    </div>
  );
}

function PermissionGroupRows({ label, permissions, catalog, roles }: { label: string; permissions: string[]; catalog: PermissionCatalog; roles: Role[] }) {
  return (
    <>
      <tr className="bg-cream/60">
        <th scope="rowgroup" colSpan={roles.length + 1} className="px-3 pb-1 pt-3 text-left">
          <span className="eyebrow">{t(label)}</span>
        </th>
      </tr>
      {permissions.map((p) => (
        <tr key={p} className="border-b border-border last:border-0 hover:bg-accent/40">
          <th scope="row" className="px-3 py-1.5 text-left font-normal">
            <span className="text-foreground">{t(catalog.permissions[p])}</span>
            <span className="ml-1.5 font-mono text-[10.5px] text-subtle">{p}</span>
          </th>
          {roles.map((r) => {
            const has = r.permissions.includes(p);
            return (
              <td key={r.id} className="px-2 py-1.5 text-center">
                {has ? <Check className="mx-auto size-3.5 text-success" aria-label={t("Granted")} /> : <span className="text-border-strong" aria-label={t("Not granted")}>·</span>}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

function RoleDialog({ open, role, catalog, onOpenChange, onSaved }: { open: boolean; role: Role | null; catalog: PermissionCatalog; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [startFrom, setStartFrom] = useState<string>("");
  const groups = useMemo(() => grouped(catalog), [catalog]);

  useEffect(() => {
    if (!open) return;
    setName(role?.name ?? "");
    setDescription(role?.description ?? "");
    setPerms(new Set(role?.permissions ?? ["dashboard:view"]));
    setStartFrom("");
  }, [open, role]);

  const toggle = (p: string, on: boolean) =>
    setPerms((prev) => {
      const next = new Set(prev);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: description.trim() || undefined, permissions: [...perms] };
      return role ? apiPatch(`/roles/${role.id}`, body) : apiPost("/roles", body);
    },
    onSuccess: () => {
      notifySuccess(role ? t("Role saved") : t("Role created"));
      onSaved();
    },
    onError: (e) => notifyError(e, t("Could not save the role")),
  });

  const conflictSoD = perms.has("cashback:approve") && perms.has("cashback:pay");

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{role ? t("Edit {name}", { name: role.name }) : t("New custom role")}</DialogTitle>
            <DialogDescription>{t("Give each role only what the job needs. Changes apply the next time each user loads a page.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <FormField label={t("Name")} htmlFor="role-name" required>
              <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={60} required />
            </FormField>
            <FormField label={t("Description")} htmlFor="role-desc">
              <Textarea id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={1} maxLength={300} className="min-h-8" />
            </FormField>
          </div>
          {!role && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {t("Start from a system role:")}
              {Object.keys(catalog.system_roles)
                .filter((k) => k !== "owner" && k !== "admin")
                .map((k) => (
                  <Button
                    key={k}
                    type="button"
                    size="sm"
                    variant={startFrom === k ? "secondary" : "outline"}
                    onClick={() => {
                      setStartFrom(k);
                      setPerms(new Set(catalog.system_roles[k]));
                    }}
                  >
                    {humanize(k)}
                  </Button>
                ))}
            </div>
          )}
          <div className="grid max-h-[50vh] gap-x-6 gap-y-4 overflow-y-auto rounded-md border border-border p-3 scrollbar-thin sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((g) => (
              <fieldset key={g.prefix} className="space-y-1.5">
                <legend className="eyebrow mb-1">{t(g.label)}</legend>
                {g.permissions.map((p) => (
                  <label key={p} className="flex items-start gap-2 text-[12.5px]">
                    <Checkbox className="mt-0.5" checked={perms.has(p)} onCheckedChange={(v) => toggle(p, v === true)} />
                    <span>{t(catalog.permissions[p])}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {conflictSoD && (
            <Notice tone="warning">
              {t("This role can both approve and pay cashback. The hub still blocks anyone from paying a payout they approved, but a role that holds only one of these is safer.")}
            </Notice>
          )}
          <DialogFooter className="items-center sm:justify-between">
            <Badge tone="muted">{tn(perms.size, "{n} permission", "{n} permissions")}</Badge>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("Cancel")}
              </Button>
              <Button type="submit" loading={save.isPending} disabled={name.trim().length < 2}>
                {role ? t("Save role") : t("Create role")}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
