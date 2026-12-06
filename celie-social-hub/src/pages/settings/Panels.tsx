import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Store } from "lucide-react";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FormField, FormGrid } from "@/components/data/FormField";
import { ModeBadge } from "@/components/data/ModeBadge";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { DateText, Mono } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { enumOptions } from "@/hooks/useListQuery";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { formatInt, t, tServer } from "@/lib/i18n";
import { useIntegrationStatus, type IntegrationInfo } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  district: string | null;
  city: string | null;
  status: "planned" | "active" | "closed";
  opening_date: string | null;
}

const BRANCHES_KEY = ["/branches"] as const;

export function BranchesPanel({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: BRANCHES_KEY, queryFn: () => apiGet<Branch[]>("/branches") });
  const [editing, setEditing] = useState<Branch | "new" | null>(null);
  const columns: Column<Branch>[] = [
    {
      key: "name",
      header: t("Branch"),
      cell: (b) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{b.name}</div>
          <Mono>{b.code}</Mono>
        </div>
      ),
    },
    { key: "address", header: t("Address"), cell: (b) => <span className="text-muted-foreground">{[b.address, b.district, b.city].filter(Boolean).join(", ") || "—"}</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    { key: "opening", header: t("Opening"), cell: (b) => <DateText value={b.opening_date} withTime={false} /> },
    { key: "status", header: t("Status"), cell: (b) => <StatusBadge status={b.status} /> },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t("Records without a branch are shared across the brand. Users assigned to a branch see that branch's records and the shared ones.")}
        </p>
        {canWrite && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> {t("Add branch")}
          </Button>
        )}
      </div>
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(b) => b.id}
        loading={isLoading}
        onRowClick={canWrite ? (b) => setEditing(b) : undefined}
        empty={<EmptyState icon={<Store />} title={t("No branches")} />}
      />
      <BranchDialog
        branch={editing === "new" ? null : editing}
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void qc.invalidateQueries({ queryKey: BRANCHES_KEY });
        }}
      />
    </div>
  );
}

function BranchDialog({ branch, open, onOpenChange, onSaved }: { branch: Branch | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  // The default city is a stored value, not interface text.
  const blank = { code: "", name: "", address: "", district: "", city: "Ho Chi Minh City", status: "planned", opening_date: "" }; // i18n-ignore
  const [f, setF] = useState(blank);
  const set = <K extends keyof typeof blank>(k: K, v: string) => setF((p) => ({ ...p, [k]: v }));
  useEffect(() => {
    if (open)
      setF(
        branch
          ? { code: branch.code, name: branch.name, address: branch.address ?? "", district: branch.district ?? "", city: branch.city ?? "", status: branch.status, opening_date: branch.opening_date ?? "" }
          : blank,
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, branch]);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        code: f.code.trim().toUpperCase(),
        name: f.name.trim(),
        address: f.address.trim() || null,
        district: f.district.trim() || null,
        city: f.city.trim() || undefined,
        status: f.status,
        opening_date: f.opening_date || null,
      };
      return branch ? apiPatch(`/branches/${branch.id}`, body) : apiPost("/branches", body);
    },
    onSuccess: () => {
      notifySuccess(branch ? t("Branch saved") : t("Branch added"));
      onSaved();
    },
    onError: (e) => notifyError(e, t("Could not save the branch")),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form
          className="grid gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{branch ? t("Edit branch") : t("Add a branch")}</DialogTitle>
            <DialogDescription>{t("Plan future studios here before they open.")}</DialogDescription>
          </DialogHeader>
          <FormGrid>
            <FormField label={t("Name")} htmlFor="br-name" required>
              <Input id="br-name" value={f.name} onChange={(e) => set("name", e.target.value)} minLength={2} maxLength={120} required />
            </FormField>
            <FormField label={t("Code")} htmlFor="br-code" required hint={t("Upper-case letters, digits and _")}>
              <Input id="br-code" value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} pattern="[A-Z0-9_]{2,20}" maxLength={20} required />
            </FormField>
            <FormField label={t("Street address")} htmlFor="br-address" className="sm:col-span-2">
              <Input id="br-address" value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={300} />
            </FormField>
            <FormField label={t("District")} htmlFor="br-district">
              <Input id="br-district" value={f.district} onChange={(e) => set("district", e.target.value)} maxLength={80} />
            </FormField>
            <FormField label={t("City")} htmlFor="br-city">
              <Input id="br-city" value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={80} />
            </FormField>
            <FormField label={t("Status")} htmlFor="br-status">
              <SelectField id="br-status" value={f.status} onValueChange={(v) => set("status", v ?? "planned")} options={enumOptions(["planned", "active", "closed"] as const)} />
            </FormField>
            <FormField label={t("Opening date")} htmlFor="br-open">
              <Input id="br-open" type="date" value={f.opening_date} onChange={(e) => set("opening_date", e.target.value)} />
            </FormField>
          </FormGrid>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending}>
              {branch ? t("Save branch") : t("Add branch")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Integrations
// ---------------------------------------------------------------------------

const INTEGRATIONS: { key: "meta" | "ai" | "storage" | "queue"; title: string; purpose: string; configure: string }[] = [
  {
    key: "meta",
    title: t("Meta (Facebook Pages & Instagram business)"),
    purpose: t("Connect business Pages and Instagram business accounts through official OAuth, publish approved posts, receive inbox messages and sync Insights."),
    configure: t("Set META_APP_ID, META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN as Worker secrets, then connect accounts from Social profiles."),
  },
  {
    key: "ai",
    title: t("AI caption provider"),
    purpose: t("Drafts and translates captions in the brand voice. Without it, drafts come from offline templates and are labelled as such, and translation is unavailable."),
    configure: t("Set AI_PROVIDER = \"anthropic\" in wrangler.toml [vars] and ANTHROPIC_API_KEY as a Worker secret."),
  },
  {
    key: "storage",
    title: t("Media storage (Cloudflare R2)"),
    purpose: t("Stores uploaded photos and videos for the Media Library."),
    configure: t("Bind an R2 bucket as MEDIA in wrangler.toml."),
  },
  {
    key: "queue",
    title: t("Background jobs (Cloudflare Queues)"),
    purpose: t("Runs publishing and metrics sync outside the request. Without it, jobs run inside the five-minute cron."),
    configure: t("Bind a Queue as JOBS (producer and consumer) in wrangler.toml."),
  },
];

export function IntegrationsPanel() {
  const status = useIntegrationStatus();
  return (
    <div className="space-y-4">
      <Notice tone="policy" title={t("Official APIs only")}>
        {t("The hub connects only through official OAuth and APIs. It never stores account passwords or session cookies. It never automates personal profiles, friend requests or bulk messages, and never bypasses checkpoints. Secrets are set on the Worker, never typed into this page.")}
      </Notice>
      <div className="grid gap-4 md:grid-cols-2">
        {INTEGRATIONS.map((i) => {
          const info: IntegrationInfo | undefined = status.data?.[i.key];
          return (
            <Card key={i.key} className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-semibold">{i.title}</h3>
                {status.isLoading ? <span className="text-xs text-muted-foreground">{t("Checking…")}</span> : <ModeBadge mode={info?.mode} />}
              </div>
              <p className="text-[12.5px] text-muted-foreground">{i.purpose}</p>
              {info?.detail && <p className="text-[12.5px]">{tServer(info.detail)}</p>}
              {info?.mode !== "live" && <p className="mt-auto border-t border-border pt-2 text-[11.5px] text-muted-foreground">{t("To enable: {steps}", { steps: i.configure })}</p>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Encryption keys (rotation helpers; owner/admin only)
// ---------------------------------------------------------------------------

interface EncryptionStatus {
  current_key_id: string;
  previous_key_configured: boolean;
  outdated: Record<string, number>;
  outdated_total: number;
}

const ENCRYPTION_KEY = ["/system/encryption"] as const;

export function EncryptionKeysPanel() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ENCRYPTION_KEY, queryFn: () => apiGet<EncryptionStatus>("/system/encryption") });
  const [confirm, setConfirm] = useState<"reencrypt" | "reindex" | null>(null);
  const s = status.data;

  async function reencryptAll() {
    let remaining = s?.outdated_total ?? 0;
    let updated = 0;
    for (let i = 0; i < 200 && remaining > 0; i++) {
      const data = await apiPost<{ updated: number; remaining: number }>("/system/encryption/reencrypt", { limit: 200 });
      updated += data.updated;
      remaining = data.remaining;
      if (data.updated === 0) break;
    }
    notifySuccess(
      t("Re-encrypted {count} value(s)", { count: formatInt(updated) }),
      remaining ? t("{count} could not be updated; try again.", { count: formatInt(remaining) }) : t("Every value now uses the current key."),
    );
  }

  async function reindexAll() {
    let after: string | null = null;
    let processed = 0;
    for (let i = 0; i < 1000; i++) {
      const data: { processed: number; next_after_id: string | null } = await apiPost("/system/encryption/reindex", { after_id: after, limit: 200 });
      processed += data.processed;
      after = data.next_after_id;
      if (!after) break;
    }
    notifySuccess(t("Rebuilt lookup indexes for {count} customer(s)", { count: formatInt(processed) }));
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="size-4 text-muted-foreground" /> {t("Data encryption keys")}
        </h3>
        {s && (
          <span className="font-mono text-[11.5px] text-muted-foreground">
            {t("current key")} <span className="text-foreground">{s.current_key_id}</span>
          </span>
        )}
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        {t("Contact details, notes, payout references and access tokens are encrypted. After rotating DATA_ENCRYPTION_KEY, re-encrypt existing values, then remove DATA_ENCRYPTION_KEY_PREVIOUS. After changing BLIND_INDEX_KEY, rebuild the lookup indexes so duplicate checks keep working.")}
      </p>
      {status.isError ? (
        <p className="text-[12.5px] text-danger">{t("Key status could not be loaded.")}</p>
      ) : s ? (
        <p className="text-[12.5px]">
          {s.outdated_total === 0
            ? t("Every encrypted value uses the current key.")
            : s.previous_key_configured
              ? t("{count} value(s) still use an older key.", { count: formatInt(s.outdated_total) })
              : t("{count} value(s) still use an older key and DATA_ENCRYPTION_KEY_PREVIOUS is not set, so they cannot be read.", { count: formatInt(s.outdated_total) })}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
        <Button variant="outline" size="sm" disabled={!s || s.outdated_total === 0 || !s.previous_key_configured} onClick={() => setConfirm("reencrypt")}>
          {t("Re-encrypt with current key")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setConfirm("reindex")}>
          {t("Rebuild lookup indexes")}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === "reencrypt" ? t("Re-encrypt stored values?") : t("Rebuild customer lookup indexes?")}
        description={
          confirm === "reencrypt"
            ? t("Every value encrypted with the previous key is rewritten with the current key. It is safe to repeat and is recorded in the audit log.")
            : t("Phone and email lookup hashes are recomputed with the current BLIND_INDEX_KEY. Only needed after that key changes. Recorded in the audit log.")
        }
        confirmLabel={confirm === "reencrypt" ? t("Re-encrypt") : t("Rebuild indexes")}
        onConfirm={async () => {
          try {
            if (confirm === "reencrypt") await reencryptAll();
            else await reindexAll();
            setConfirm(null);
          } catch (e) {
            notifyError(e, t("The operation stopped part-way; it is safe to run again"));
          } finally {
            void qc.invalidateQueries({ queryKey: ENCRYPTION_KEY });
          }
        }}
      />
    </Card>
  );
}
