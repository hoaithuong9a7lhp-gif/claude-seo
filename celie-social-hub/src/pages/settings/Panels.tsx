import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Store } from "lucide-react";
import { SERVICE_CATEGORIES, humanize } from "@shared/constants";
import { formatVND } from "@shared/format";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FormField, FormGrid } from "@/components/data/FormField";
import { ModeBadge } from "@/components/data/ModeBadge";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { DateText, Mono } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { enumOptions } from "@/hooks/useListQuery";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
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
      header: "Branch",
      cell: (b) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{b.name}</div>
          <Mono>{b.code}</Mono>
        </div>
      ),
    },
    { key: "address", header: "Address", cell: (b) => <span className="text-muted-foreground">{[b.address, b.district, b.city].filter(Boolean).join(", ") || "—"}</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    { key: "opening", header: "Opening", cell: (b) => <DateText value={b.opening_date} withTime={false} /> },
    { key: "status", header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Records without a branch are shared across the brand. Users assigned to a branch see that branch's records and the shared ones.
        </p>
        {canWrite && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> Add branch
          </Button>
        )}
      </div>
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(b) => b.id}
        loading={isLoading}
        onRowClick={canWrite ? (b) => setEditing(b) : undefined}
        empty={<EmptyState icon={<Store />} title="No branches" />}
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
  const blank = { code: "", name: "", address: "", district: "", city: "Ho Chi Minh City", status: "planned", opening_date: "" };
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
      notifySuccess(branch ? "Branch saved" : "Branch added");
      onSaved();
    },
    onError: (e) => notifyError(e, "Could not save the branch"),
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
            <DialogTitle>{branch ? "Edit branch" : "Add a branch"}</DialogTitle>
            <DialogDescription>Plan future studios here before they open.</DialogDescription>
          </DialogHeader>
          <FormGrid>
            <FormField label="Name" htmlFor="br-name" required>
              <Input id="br-name" value={f.name} onChange={(e) => set("name", e.target.value)} minLength={2} maxLength={120} required />
            </FormField>
            <FormField label="Code" htmlFor="br-code" required hint="Upper-case letters, digits and _">
              <Input id="br-code" value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} pattern="[A-Z0-9_]{2,20}" maxLength={20} required />
            </FormField>
            <FormField label="Street address" htmlFor="br-address" className="sm:col-span-2">
              <Input id="br-address" value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={300} />
            </FormField>
            <FormField label="District" htmlFor="br-district">
              <Input id="br-district" value={f.district} onChange={(e) => set("district", e.target.value)} maxLength={80} />
            </FormField>
            <FormField label="City" htmlFor="br-city">
              <Input id="br-city" value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={80} />
            </FormField>
            <FormField label="Status" htmlFor="br-status">
              <SelectField id="br-status" value={f.status} onValueChange={(v) => set("status", v ?? "planned")} options={enumOptions(["planned", "active", "closed"] as const)} />
            </FormField>
            <FormField label="Opening date" htmlFor="br-open">
              <Input id="br-open" type="date" value={f.opening_date} onChange={(e) => set("opening_date", e.target.value)} />
            </FormField>
          </FormGrid>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {branch ? "Save branch" : "Add branch"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Service menu
// ---------------------------------------------------------------------------

interface Service {
  id: string;
  name: string;
  name_en: string | null;
  category: string;
  duration_min: number;
  price: number;
  active: boolean;
  branch_id: string | null;
}

const SERVICES_KEY = ["/services", "all"] as const;

export function ServicesPanel({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: SERVICES_KEY, queryFn: () => apiGet<Service[]>("/services", { active: "all" }) });
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ["/services"] });
  const toggle = useMutation({
    mutationFn: (s: Service) => apiPatch(`/services/${s.id}`, { active: !s.active }),
    onSuccess: invalidate,
    onError: (e) => notifyError(e, "Could not update the service"),
  });
  const columns: Column<Service>[] = [
    {
      key: "name",
      header: "Service",
      cell: (s) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{s.name}</div>
          {s.name_en && <div className="truncate text-[11.5px] text-muted-foreground">{s.name_en}</div>}
        </div>
      ),
    },
    { key: "category", header: "Category", cell: (s) => humanize(s.category), className: "hidden sm:table-cell", headerClassName: "hidden sm:table-cell" },
    { key: "duration", header: "Duration", cell: (s) => <span className="num">{s.duration_min} min</span> },
    { key: "price", header: "Price", cell: (s) => <span className="num">{formatVND(s.price)}</span>, className: "text-right", headerClassName: "text-right" },
    {
      key: "active",
      header: "On menu",
      cell: (s) =>
        canWrite ? (
          <Switch checked={s.active} onCheckedChange={() => toggle.mutate(s)} onClick={(e) => e.stopPropagation()} aria-label={`${s.active ? "Hide" : "Show"} ${s.name}`} />
        ) : (
          <StatusBadge status={s.active ? "active" : "inactive"} />
        ),
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Prices are used to quote bookings and to calculate campaign cashback from the actual service value. Hidden services stay on past bookings.
        </p>
        {canWrite && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> Add service
          </Button>
        )}
      </div>
      <DataTable columns={columns} rows={data ?? []} rowKey={(s) => s.id} loading={isLoading} onRowClick={canWrite ? (s) => setEditing(s) : undefined} empty={<EmptyState title="No services yet" />} />
      <ServiceDialog
        service={editing === "new" ? null : editing}
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={() => {
          setEditing(null);
          invalidate();
        }}
      />
    </div>
  );
}

function ServiceDialog({ service, open, onOpenChange, onSaved }: { service: Service | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: "", name_en: "", category: "manicure", duration_min: "60", price: "", active: true });
  useEffect(() => {
    if (open)
      setF({
        name: service?.name ?? "",
        name_en: service?.name_en ?? "",
        category: service?.category ?? "manicure",
        duration_min: String(service?.duration_min ?? 60),
        price: service ? String(service.price) : "",
        active: service?.active ?? true,
      });
  }, [open, service]);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name.trim(), name_en: f.name_en.trim() || null, category: f.category, duration_min: Number(f.duration_min), price: Number(f.price), active: f.active };
      return service ? apiPatch(`/services/${service.id}`, body) : apiPost("/services", body);
    },
    onSuccess: () => {
      notifySuccess(service ? "Service saved" : "Service added");
      onSaved();
    },
    onError: (e) => notifyError(e, "Could not save the service"),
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
            <DialogTitle>{service ? "Edit service" : "Add a service"}</DialogTitle>
          </DialogHeader>
          <FormGrid>
            <FormField label="Name (Vietnamese)" htmlFor="svc-name" required>
              <Input id="svc-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} required />
            </FormField>
            <FormField label="Name (English)" htmlFor="svc-name-en">
              <Input id="svc-name-en" value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} maxLength={120} />
            </FormField>
            <FormField label="Category" htmlFor="svc-cat">
              <SelectField id="svc-cat" value={f.category} onValueChange={(v) => setF({ ...f, category: v ?? "other" })} options={enumOptions(SERVICE_CATEGORIES)} />
            </FormField>
            <FormField label="Duration (minutes)" htmlFor="svc-dur">
              <Input id="svc-dur" type="number" min={5} max={600} value={f.duration_min} onChange={(e) => setF({ ...f, duration_min: e.target.value })} required />
            </FormField>
            <FormField label="Price (VND)" htmlFor="svc-price" required hint={f.price ? formatVND(Number(f.price)) : undefined}>
              <Input id="svc-price" type="number" min={0} step={1000} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} required />
            </FormField>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} /> On the menu
            </label>
          </FormGrid>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!f.name.trim() || f.price === ""}>
              {service ? "Save service" : "Add service"}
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
    title: "Meta (Facebook Pages & Instagram business)",
    purpose: "Connect business Pages and Instagram business accounts through official OAuth, publish approved posts, receive inbox messages and sync Insights.",
    configure: "Set META_APP_ID, META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN as Worker secrets, then connect accounts from Social profiles.",
  },
  {
    key: "ai",
    title: "AI caption provider",
    purpose: "Drafts and translates captions in the brand voice. Without it, drafts come from offline templates and are labelled as such, and translation is unavailable.",
    configure: "Set AI_PROVIDER = \"anthropic\" in wrangler.toml [vars] and ANTHROPIC_API_KEY as a Worker secret.",
  },
  {
    key: "storage",
    title: "Media storage (Cloudflare R2)",
    purpose: "Stores uploaded photos and videos for the Media Library.",
    configure: "Bind an R2 bucket as MEDIA in wrangler.toml.",
  },
  {
    key: "queue",
    title: "Background jobs (Cloudflare Queues)",
    purpose: "Runs publishing and metrics sync outside the request. Without it, jobs run inside the five-minute cron.",
    configure: "Bind a Queue as JOBS (producer and consumer) in wrangler.toml.",
  },
];

export function IntegrationsPanel() {
  const status = useIntegrationStatus();
  return (
    <div className="space-y-4">
      <Notice tone="policy" title="Official APIs only">
        The hub connects only through official OAuth and APIs. It never stores account passwords or session cookies. It never automates personal profiles, friend requests or bulk messages, and never bypasses checkpoints. Secrets are set on the Worker, never typed into this page.
      </Notice>
      <div className="grid gap-4 md:grid-cols-2">
        {INTEGRATIONS.map((i) => {
          const info: IntegrationInfo | undefined = status.data?.[i.key];
          return (
            <Card key={i.key} className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-semibold">{i.title}</h3>
                {status.isLoading ? <span className="text-xs text-muted-foreground">Checking…</span> : <ModeBadge mode={info?.mode} />}
              </div>
              <p className="text-[12.5px] text-muted-foreground">{i.purpose}</p>
              {info?.detail && <p className="text-[12.5px]">{info.detail}</p>}
              {info?.mode !== "live" && <p className="mt-auto border-t border-border pt-2 text-[11.5px] text-muted-foreground">To enable: {i.configure}</p>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
