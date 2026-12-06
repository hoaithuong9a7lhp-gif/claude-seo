import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, KeyRound } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { DateText } from "@/components/data/Text";
import { apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanize, t, tServer, tx } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { isLocked, type AdminUser, type Branch, type Role } from "./types";

export function UserFormDialog({
  open,
  onOpenChange,
  user,
  roles,
  branches,
  onCreated,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  user: AdminUser | null;
  roles: Role[];
  branches: Branch[];
  onCreated: (result: { user: AdminUser; temporary_password: string }) => void;
  onSaved: () => void;
}) {
  const { me } = useAuth();
  const [f, setF] = useState({ email: "", display_name: "", role_id: "", branch_id: "", status: "active", unlock: false });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const editing = !!user;
  const self = user?.id === me?.user.id;
  const iAmOwner = me?.user.role_id === "owner";

  useEffect(() => {
    if (open)
      setF({
        email: user?.email ?? "",
        display_name: user?.display_name ?? "",
        role_id: user?.role_id ?? "",
        branch_id: user?.branch_id ?? "",
        status: user?.status ?? "active",
        unlock: false,
      });
  }, [open, user]);

  const save = useMutation({
    mutationFn: async () => {
      if (user) {
        return apiPatch(`/users/${user.id}`, {
          display_name: f.display_name.trim(),
          role_id: f.role_id,
          branch_id: f.branch_id || null,
          status: f.status,
          ...(f.unlock ? { unlock: true } : {}),
        });
      }
      return apiPost<{ user: AdminUser; temporary_password: string }>("/users", {
        email: f.email.trim(),
        display_name: f.display_name.trim(),
        role_id: f.role_id,
        branch_id: f.branch_id || null,
      });
    },
    onSuccess: (r) => {
      if (user) {
        notifySuccess(t("User saved"), f.status === "disabled" || f.role_id !== user.role_id ? t("Their active sessions were signed out.") : undefined);
        onSaved();
      } else {
        onCreated(r as { user: AdminUser; temporary_password: string });
      }
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not save the user")),
  });

  const roleOptions = roles.filter((r) => r.id !== "owner" || iAmOwner || user?.role_id === "owner").map((r) => ({ value: r.id, label: tServer(r.name) }));
  const branchOptions = branches.map((b) => ({ value: b.id, label: `${b.name}${b.status !== "active" ? ` (${humanize(b.status).toLocaleLowerCase()})` : ""}` }));

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit user") : t("Add a team member")}</DialogTitle>
            <DialogDescription>
              {editing ? user?.email : t("A temporary password is generated and shown once. The person must change it the first time they sign in.")}
            </DialogDescription>
          </DialogHeader>
          {!editing && (
            <FormField label={t("Work email")} htmlFor="u-email" required>
              <Input id="u-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={200} required autoFocus />
            </FormField>
          )}
          <FormField label={t("Name")} htmlFor="u-name" required>
            <Input id="u-name" value={f.display_name} onChange={(e) => set("display_name", e.target.value)} maxLength={120} required />
          </FormField>
          <FormGrid>
            <FormField label={t("Role")} htmlFor="u-role" required hint={self ? t("You cannot change your own role.") : undefined}>
              <SelectField id="u-role" value={f.role_id} onValueChange={(v) => set("role_id", v ?? "")} options={roleOptions} placeholder={t("Choose a role")} disabled={self} />
            </FormField>
            <FormField label={t("Branch")} htmlFor="u-branch" hint={t("Limits the person to one branch's records. Leave empty for all branches.")}>
              <SelectField id="u-branch" value={f.branch_id} onValueChange={(v) => set("branch_id", v ?? "")} options={branchOptions} emptyLabel={t("All branches")} />
            </FormField>
          </FormGrid>
          {editing && (
            <FormField label={t("Status")} htmlFor="u-status" hint={self ? t("You cannot disable your own account.") : t("Disabling signs the person out everywhere.")}>
              <SelectField
                id="u-status"
                value={f.status}
                onValueChange={(v) => set("status", v ?? "active")}
                options={[
                  { value: "active", label: t("Active") },
                  { value: "disabled", label: t("Disabled") },
                ]}
                disabled={self}
              />
            </FormField>
          )}
          {user && isLocked(user) && (
            <Notice tone="warning" title={t("Locked after failed sign-in attempts")}>
              {tx("Locked until {date}.", { date: <DateText value={user.locked_until} /> })}
              <label className="mt-2 flex items-center gap-2 text-foreground">
                <Checkbox checked={f.unlock} onCheckedChange={(v) => set("unlock", v === true)} /> {t("Unlock now")}
              </label>
            </Notice>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!f.display_name.trim() || !f.role_id || (!editing && !f.email.trim())}>
              {editing ? t("Save changes") : t("Create user")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shows a generated temporary password exactly once. It is never stored in the browser. */
export function TemporaryPasswordDialog({ value, onClose }: { value: { name: string; email: string; password: string } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [value]);
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-cherry" /> {t("Temporary password")}
          </DialogTitle>
          <DialogDescription>
            {t("For {name} ({email}). You will not be able to see it again after closing this window.", { name: value?.name ?? "", email: value?.email ?? "" })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <code className="flex-1 select-all rounded-md border border-border-strong bg-cream px-3 py-2 font-mono text-sm tracking-wide">{value?.password}</code>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("Copy password")}
            onClick={async () => {
              if (!value) return;
              try {
                await navigator.clipboard.writeText(value.password);
                setCopied(true);
              } catch {
                notifyError(new Error(t("Copy failed. Select the password and copy it manually.")));
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
        <Notice tone="policy">{t("Share it in person or through a private channel, never in a group chat. The person must choose a new password the first time they sign in.")}</Notice>
        <DialogFooter>
          <Button onClick={onClose}>{t("I have shared it securely")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
