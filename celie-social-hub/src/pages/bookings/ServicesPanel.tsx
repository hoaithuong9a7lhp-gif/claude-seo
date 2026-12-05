import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Scissors } from "lucide-react";
import { SERVICE_CATEGORIES } from "@shared/constants";
import { formatVND } from "@shared/format";
import { DataTable, EmptyState, FormField, FormGrid, MoneyText, Notice, type Column } from "@/components/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { enumOptions } from "@/hooks/useListQuery";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useServices } from "./BookingFormDialog";
import { SERVICE_CATEGORY_LABELS, type Service } from "./types";

/** The service menu. Anyone can read it; editing is a settings permission. */
export function ServicesPanel() {
  const { can } = useAuth();
  const canEdit = can("settings:write");
  const services = useServices(true);
  const [editing, setEditing] = useState<Service | "new" | null>(null);

  const columns: Column<Service>[] = [
    {
      key: "name",
      header: "Service",
      cell: (s) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-foreground">{s.name}</div>
          {s.name_en && <div className="truncate text-[11.5px] text-muted-foreground">{s.name_en}</div>}
        </div>
      ),
    },
    { key: "cat", header: "Category", cell: (s) => SERVICE_CATEGORY_LABELS[s.category] ?? s.category },
    { key: "dur", header: "Duration", cell: (s) => <span className="num">{s.duration_min} min</span>, className: "text-right", headerClassName: "text-right" },
    { key: "price", header: "Price", cell: (s) => <MoneyText value={s.price} />, className: "text-right", headerClassName: "text-right" },
    { key: "active", header: "Status", cell: (s) => (s.active ? <Badge tone="success">On menu</Badge> : <Badge tone="muted">Hidden</Badge>) },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      className: "w-10 text-right",
      cell: (s) =>
        canEdit ? (
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
            <Pencil />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12.5px] text-muted-foreground">Menu prices fill in the quoted price on new bookings. Hidden services stay on past bookings.</p>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> Add service
          </Button>
        )}
      </div>
      <DataTable
        columns={columns}
        rows={services.data ?? []}
        rowKey={(s) => s.id}
        loading={services.isLoading}
        rowClassName={(s) => (s.active ? undefined : "opacity-60")}
        empty={<EmptyState icon={<Scissors />} title="No services yet" description={canEdit ? "Add the studio's menu so bookings can use it." : "An admin can add the studio's menu."} />}
      />
      {!canEdit && <p className="text-[11.5px] text-muted-foreground">Only owners and admins can change the menu.</p>}
      <ServiceDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} service={editing === "new" ? null : editing} />
    </div>
  );
}

function ServiceDialog({ open, onOpenChange, service }: { open: boolean; onOpenChange: (o: boolean) => void; service: Service | null }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [category, setCategory] = useState("manicure");
  const [duration, setDuration] = useState("60");
  const [price, setPrice] = useState("");
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(service?.name ?? "");
    setNameEn(service?.name_en ?? "");
    setCategory(service?.category ?? "manicure");
    setDuration(String(service?.duration_min ?? 60));
    setPrice(service ? String(service.price) : "");
    setActive(service?.active ?? true);
    setError(null);
  }, [open, service]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        name_en: nameEn.trim() || null,
        category,
        duration_min: Math.round(Number(duration)),
        price: Math.round(Number(price)),
        active,
      };
      return service ? apiPatch<Service>(`/services/${service.id}`, body) : apiPost<Service>("/services", body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/services"] });
      notifySuccess(service ? "Service updated" : "Service added");
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError) setError(e.detailLines.length ? `${e.message} — ${e.detailLines.join("; ")}` : e.message);
      else notifyError(e, "Could not save the service");
    },
  });

  const priceNum = Number(price);
  const valid = !!name.trim() && price.trim() !== "" && Number.isFinite(priceNum) && priceNum >= 0 && Number(duration) >= 5;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{service ? `Edit ${service.name}` : "Add service"}</DialogTitle>
            <DialogDescription>Price changes apply to new bookings only; existing quotes stay as they are.</DialogDescription>
          </DialogHeader>
          <FormGrid cols={2}>
            <FormField label="Name (Vietnamese)" htmlFor="sv-name" required>
              <Input id="sv-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus />
            </FormField>
            <FormField label="Name (English)" htmlFor="sv-name-en">
              <Input id="sv-name-en" value={nameEn} onChange={(e) => setNameEn(e.target.value)} maxLength={120} />
            </FormField>
            <FormField label="Category">
              <SelectField value={category} onValueChange={(v) => setCategory(v ?? "other")} options={enumOptions(SERVICE_CATEGORIES, SERVICE_CATEGORY_LABELS)} aria-label="Category" />
            </FormField>
            <FormField label="Duration (min)" htmlFor="sv-dur" required>
              <Input id="sv-dur" type="number" min={5} max={600} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} required />
            </FormField>
            <FormField label="Price (VND)" htmlFor="sv-price" required hint={valid ? formatVND(priceNum) : undefined}>
              <Input id="sv-price" type="number" min={0} step={1000} value={price} onChange={(e) => setPrice(e.target.value)} required />
            </FormField>
            <FormField label="On the menu">
              <label className="flex h-8 items-center gap-2 text-[13px]">
                <Switch checked={active} onCheckedChange={setActive} aria-label="Active" /> {active ? "Shown for new bookings" : "Hidden"}
              </label>
            </FormField>
          </FormGrid>
          {error && <Notice tone="danger">{error}</Notice>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!valid}>
              {service ? "Save service" : "Add service"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
