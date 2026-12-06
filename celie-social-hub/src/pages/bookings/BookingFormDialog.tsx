import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { BOOKING_SOURCES } from "@shared/constants";
import { humanize, t } from "@/lib/i18n";
import { formatVND } from "@/lib/format";
import { FormField, FormGrid, Notice, StatusBadge } from "@/components/data";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { enumOptions } from "@/hooks/useListQuery";
import { ApiError, apiGet, apiList, apiSend } from "@/lib/api";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/lib/dates";
import { notifyError } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { BOOKING_SOURCE_LABELS, type BookingRow, type Service } from "./types";

interface CustomerHit {
  id: string;
  display_name: string;
  customer_type: string;
  lead_status: string;
  phone_hint: string | null;
  social_handle: string | null;
}

export function useServices(all = false) {
  return useQuery({ queryKey: ["/services", all ? "all" : "active"], queryFn: () => apiGet<Service[]>("/services", all ? { active: "all" } : undefined), staleTime: 60_000 });
}

const toInt = (s: string): number | null => {
  const n = Number(s.replace(/[^\d]/g, ""));
  return s.trim() === "" || !Number.isFinite(n) ? null : Math.round(n);
};

export interface BookingSaved {
  booking: BookingRow;
  warnings: string[];
  created: boolean;
}

/** Create or edit a booking. Overlap warnings come back from the server and are shown after saving. */
export function BookingFormDialog({
  open,
  onOpenChange,
  booking,
  initialCustomerId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  booking?: BookingRow | null;
  initialCustomerId?: string | null;
  onSaved: (r: BookingSaved) => void;
}) {
  const qc = useQueryClient();
  const services = useServices();
  const editing = !!booking;
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [serviceId, setServiceId] = useState<string | undefined>(undefined);
  const [serviceName, setServiceName] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [duration, setDuration] = useState("");
  const [technician, setTechnician] = useState("");
  const [source, setSource] = useState("other");
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<"requested" | "confirmed">("requested");
  const [error, setError] = useState<string | null>(null);

  // Preselected customer (e.g. "New booking" from a customer record).
  const preset = useQuery({
    queryKey: ["customer", initialCustomerId],
    queryFn: () => apiGet<{ id: string; display_name: string }>(`/customers/${initialCustomerId}`),
    enabled: open && !booking && !!initialCustomerId,
  });

  const wasOpen = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (!opening) return;
    setError(null);
    if (booking) {
      setCustomer(booking.customer_id ? { id: booking.customer_id, name: booking.customer_name ?? t("Customer") } : null);
      setServiceId(booking.service_id ?? undefined);
      setServiceName(booking.service_id ? "" : booking.service_name);
      setScheduledAt(toLocalInput(booking.scheduled_at));
      setDuration(String(booking.duration_min));
      setTechnician(booking.technician ?? "");
      setSource(booking.source);
      setPrice(booking.price_quoted != null ? String(booking.price_quoted) : "");
      setNotes(booking.notes ?? "");
    } else {
      setCustomer(null);
      setServiceId(undefined);
      setServiceName("");
      setScheduledAt("");
      setDuration("");
      setTechnician("");
      setSource("other");
      setPrice("");
      setNotes("");
      setStatus("requested");
    }
  }, [open, booking]);

  useEffect(() => {
    if (open && !booking && preset.data) setCustomer({ id: preset.data.id, name: preset.data.display_name });
  }, [open, booking, preset.data]);

  const selectedService = services.data?.find((s) => s.id === serviceId);
  const pickService = (id: string | undefined) => {
    setServiceId(id);
    const s = services.data?.find((x) => x.id === id);
    if (s) {
      setDuration(String(s.duration_min));
      setPrice(String(s.price));
      setServiceName("");
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      const iso = fromLocalInput(scheduledAt);
      if (!iso) throw new ApiError(400, "validation_error", t("Choose a date and time"));
      const body = {
        customer_id: customer?.id ?? null,
        service_id: serviceId ?? null,
        ...(serviceName.trim() && !serviceId ? { service_name: serviceName.trim() } : {}),
        scheduled_at: iso,
        ...(toInt(duration) ? { duration_min: toInt(duration) } : {}),
        technician: technician.trim() || null,
        source,
        price_quoted: toInt(price),
        notes: notes.trim() || null,
      };
      const res = editing
        ? await apiSend<BookingRow, { warnings: string[] }>("PATCH", `/bookings/${booking!.id}`, body)
        : await apiSend<BookingRow, { warnings: string[] }>("POST", "/bookings", { ...body, status });
      return { booking: res.data, warnings: res.warnings ?? [], created: !editing };
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["/bookings"] });
      if (r.booking.customer_id) void qc.invalidateQueries({ queryKey: ["customer", r.booking.customer_id] });
      onOpenChange(false);
      onSaved(r);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const lines = e.detailLines;
        setError(lines.length ? `${e.message} — ${lines.join("; ")}` : e.message);
      } else notifyError(e, t("Could not save the booking"));
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    save.mutate();
  };

  const canSubmit = !!scheduledAt && (!!serviceId || !!serviceName.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit booking") : t("New booking")}</DialogTitle>
            <DialogDescription>{t("Times are studio time (Asia/Ho_Chi_Minh). Overlaps are flagged after saving; staff decide.")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[66vh] space-y-4 overflow-y-auto pr-1 scrollbar-thin">
            <FormField label={t("Customer")} hint={t("Optional for a walk-in without a record. Search by name, handle, referral code, or full phone / email.")}>
              <CustomerPicker value={customer} onChange={setCustomer} />
            </FormField>
            <FormGrid cols={2}>
              <FormField label={t("Service")} required={!serviceName.trim()}>
                <SelectField
                  value={serviceId}
                  onValueChange={pickService}
                  options={(services.data ?? []).map((s) => ({ value: s.id, label: `${s.name} · ${formatVND(s.price)}` }))}
                  emptyLabel={t("Other (type a name)")}
                  placeholder={services.isLoading ? t("Loading…") : t("Choose a service")}
                  aria-label={t("Service")}
                />
              </FormField>
              {!serviceId ? (
                <FormField label={t("Service name")} htmlFor="bk-svc-name" required>
                  <Input id="bk-svc-name" value={serviceName} onChange={(e) => setServiceName(e.target.value)} maxLength={120} placeholder={t("e.g. Gel removal + care")} />
                </FormField>
              ) : (
                <FormField label={t("Menu price")}>
                  <p className="flex h-8 items-center text-[13px] text-muted-foreground">
                    {selectedService ? `${formatVND(selectedService.price)} · ${t("{n} min", { n: selectedService.duration_min })}` : "—"}
                  </p>
                </FormField>
              )}
              <FormField label={t("Date and time")} htmlFor="bk-when" required>
                <Input id="bk-when" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} required />
              </FormField>
              <FormField label={t("Duration (min)")} htmlFor="bk-dur" hint={serviceId ? t("From the service; adjust if needed.") : t("Defaults to 60.")}>
                <Input id="bk-dur" type="number" inputMode="numeric" min={5} max={600} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} />
              </FormField>
              <FormField label={t("Technician")} htmlFor="bk-tech" hint={t("Used to flag overlapping bookings.")}>
                <Input id="bk-tech" value={technician} onChange={(e) => setTechnician(e.target.value)} maxLength={80} />
              </FormField>
              <FormField label={t("Quoted price (VND)")} htmlFor="bk-price" hint={toInt(price) != null ? formatVND(toInt(price)) : t("Defaults to the menu price.")}>
                <Input id="bk-price" type="number" inputMode="numeric" min={0} step={1000} value={price} onChange={(e) => setPrice(e.target.value)} />
              </FormField>
              <FormField label={t("Booked via")}>
                <SelectField value={source} onValueChange={(v) => setSource(v ?? "other")} options={enumOptions(BOOKING_SOURCES, BOOKING_SOURCE_LABELS)} aria-label={t("Booking source")} />
              </FormField>
              {!editing && (
                <FormField label={t("Status")}>
                  <SelectField
                    value={status}
                    onValueChange={(v) => setStatus((v as "requested" | "confirmed") ?? "requested")}
                    options={[
                      { value: "requested", label: humanize("requested") },
                      { value: "confirmed", label: t("Confirmed with the customer") },
                    ]}
                    aria-label={t("Status")}
                  />
                </FormField>
              )}
            </FormGrid>
            <FormField label={t("Notes")} htmlFor="bk-notes">
              <Textarea id="bk-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </FormField>
            {editing && booking!.campaign_enrollment_id && <Notice tone="info">{t("This booking is linked to a campaign enrollment.")}</Notice>}
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!canSubmit}>
              {editing ? t("Save changes") : t("Create booking")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CustomerPicker({ value, onChange }: { value: { id: string; name: string } | null; onChange: (v: { id: string; name: string } | null) => void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const hits = useQuery({
    queryKey: ["/customers", { q, page_size: 8, picker: 1 }],
    queryFn: ({ signal }) => apiList<CustomerHit>("/customers", { q, page_size: 8 }, signal),
    enabled: q.length >= 2,
  });

  if (value) {
    return (
      <div className="flex h-8 items-center justify-between rounded-md border border-border-strong bg-surface px-2.5 text-[13px]">
        <span className="truncate font-medium">{value.name}</span>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={t("Clear customer")} onClick={() => onChange(null)}>
          <X />
        </Button>
      </div>
    );
  }
  const rows = hits.data?.data ?? [];
  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Search customers…")} className="pl-8" aria-label={t("Search customers")} />
      </div>
      {q.length >= 2 && (
        <ul className="mt-1 max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border bg-surface scrollbar-thin">
          {hits.isLoading ? (
            <li className="px-3 py-2 text-[12.5px] text-muted-foreground">{t("Searching…")}</li>
          ) : rows.length === 0 ? (
            <li className="px-3 py-2 text-[12.5px] text-muted-foreground">{t("No match. Phone and email must be typed in full.")}</li>
          ) : (
            rows.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-accent/60")}
                  onClick={() => {
                    onChange({ id: c.id, name: c.display_name });
                    setText("");
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{c.display_name}</span>
                    <span className="text-muted-foreground"> · {[humanize(c.customer_type), c.social_handle, c.phone_hint].filter(Boolean).join(" · ")}</span>
                  </span>
                  <StatusBadge status={c.lead_status} />
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** Formats a booking for confirmation copy. */
export const bookingLabel = (b: BookingRow) => `${b.customer_name ?? t("Walk-in customer")} · ${b.service_name} · ${formatDateTime(b.scheduled_at)}`;
