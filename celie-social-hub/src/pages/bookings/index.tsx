import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, Download, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import { BOOKING_SOURCES } from "@shared/constants";
import { humanize } from "@/lib/i18n";
import { formatVND } from "@/lib/format";
import { ConfirmDialog, DataTable, DateText, EmptyState, FilterBar, FormField, MoneyText, Notice, PageHeader, Pagination, StatusBadge, type Column } from "@/components/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { ApiError, apiDelete, downloadCsv, apiSend } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatTime } from "@/lib/dates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { BookingFormDialog, bookingLabel, type BookingSaved } from "./BookingFormDialog";
import { ServicesPanel } from "./ServicesPanel";
import { BOOKING_SOURCE_LABELS, BOOKING_TRANSITIONS, STATUS_ACTION_LABELS, type BookingRow, type BookingStatus } from "./types";

const STATUS_FILTERS = [
  { value: "requested,confirmed", label: "Requested or confirmed" },
  { value: "requested", label: "Requested" },
  { value: "confirmed", label: "Confirmed" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "no_show", label: "No-show" },
];

const UI_KEYS = ["tab", "view", "new"];

export default function BookingsPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const canWrite = can("bookings:write");
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") === "services" ? "services" : "bookings";

  const list = useListQuery<BookingRow>("/bookings", {
    defaults: { view: "upcoming" },
    pageSize: 25,
    enabled: tab === "bookings",
    mapParams: (params) => {
      const rest = { ...params };
      const upcoming = rest.view !== "all";
      for (const k of UI_KEYS) delete rest[k];
      if (upcoming) rest.upcoming = "1";
      return rest;
    },
  });
  const p = list.params;
  const upcoming = p.view !== "all";

  const [form, setForm] = useState<{ booking: BookingRow | null; customerId?: string | null } | null>(null);
  const [statusChange, setStatusChange] = useState<{ booking: BookingRow; to: BookingStatus } | null>(null);
  const [deleting, setDeleting] = useState<BookingRow | null>(null);
  const [warnings, setWarnings] = useState<{ label: string; lines: string[] } | null>(null);
  const [hint, setHint] = useState<{ text: string; campaignId: string | null } | null>(null);

  // "New booking" deep link from a customer record: /bookings?new=1&customer_id=…
  useEffect(() => {
    if (searchParams.get("new") === "1" && canWrite) {
      setForm({ booking: null, customerId: searchParams.get("customer_id") });
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("new");
          return next;
        },
        { replace: true },
      );
    }
  }, [searchParams, setSearchParams, canWrite]);

  const setTab = (v: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === "services") next.set("tab", "services");
        else next.delete("tab");
        next.delete("page");
        return next;
      },
      { replace: true },
    );

  const changeStatus = useMutation({
    mutationFn: ({ booking, to, price_final, reason }: { booking: BookingRow; to: BookingStatus; price_final?: number | null; reason?: string | null; fromDialog?: boolean }) =>
      apiSend<BookingRow, { hint: string }>("POST", `/bookings/${booking.id}/status`, {
        status: to,
        ...(to === "completed" ? { price_final: price_final ?? null } : {}),
        ...(reason ? { reason } : {}),
      }),
    onSuccess: (res, v) => {
      void qc.invalidateQueries({ queryKey: ["/bookings"] });
      if (v.booking.customer_id) void qc.invalidateQueries({ queryKey: ["customer", v.booking.customer_id] });
      notifySuccess(`Booking ${humanize(v.to).toLowerCase()}`, v.booking.customer_name ?? undefined);
      if (res.hint) setHint({ text: res.hint, campaignId: res.data.campaign_id });
    },
    // The status dialog shows its own error inline.
    onError: (e, v) => !v.fromDialog && notifyError(e, "Could not change the status"),
  });

  const remove = useMutation({
    mutationFn: (b: BookingRow) => apiDelete(`/bookings/${b.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/bookings"] });
      notifySuccess("Booking deleted");
    },
    onError: (e) => notifyError(e, "Could not delete the booking"),
  });

  const onSaved = (r: BookingSaved) => {
    notifySuccess(r.created ? "Booking created" : "Booking updated", bookingLabel(r.booking));
    setWarnings(r.warnings.length ? { label: bookingLabel(r.booking), lines: r.warnings } : null);
  };

  const columns: Column<BookingRow>[] = [
    {
      key: "when",
      header: "When",
      sortKey: "scheduled_at",
      cell: (b) => (
        <div className="whitespace-nowrap">
          <DateText value={b.scheduled_at} withTime={false} className="text-foreground" />
          <div className="num text-[11.5px] text-muted-foreground">
            {formatTime(b.scheduled_at)} · {b.duration_min} min
          </div>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      cell: (b) =>
        b.customer_id ? (
          <Link to={`/customers/${b.customer_id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-foreground hover:text-cherry hover:underline">
            {b.customer_name ?? "Customer"}
          </Link>
        ) : (
          <span className="text-muted-foreground">Walk-in (no record)</span>
        ),
    },
    {
      key: "service",
      header: "Service",
      cell: (b) => (
        <span className="flex items-center gap-1.5">
          <span className="line-clamp-1">{b.service_name}</span>
          {b.campaign_enrollment_id && <Badge tone="info">Campaign</Badge>}
        </span>
      ),
    },
    { key: "tech", header: "Technician", cell: (b) => b.technician ?? <span className="text-subtle">—</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    { key: "status", header: "Status", sortKey: "status", cell: (b) => <StatusBadge status={b.status} /> },
    {
      key: "source",
      header: "Via",
      cell: (b) => <span className="text-muted-foreground">{BOOKING_SOURCE_LABELS[b.source] ?? humanize(b.source)}</span>,
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    {
      key: "price",
      header: "Price",
      cell: (b) =>
        b.price_final != null ? (
          <MoneyText value={b.price_final} />
        ) : (
          <span title="Quoted">
            <MoneyText value={b.price_quoted} className="text-muted-foreground" />
          </span>
        ),
      className: "text-right",
      headerClassName: "text-right",
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      className: "w-10 text-right",
      cell: (b) => {
        if (!canWrite) return null;
        const next = BOOKING_TRANSITIONS[b.status] ?? [];
        const editable = b.status !== "completed";
        const deletable = b.status !== "completed" && !b.campaign_enrollment_id;
        if (!next.length && !editable && !deletable) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${bookingLabel(b)}`} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              {next.map((to) => (
                <DropdownMenuItem
                  key={to}
                  destructive={to === "cancelled" || to === "no_show"}
                  onSelect={() => (to === "confirmed" || to === "requested" ? changeStatus.mutate({ booking: b, to }) : setStatusChange({ booking: b, to }))}
                >
                  {STATUS_ACTION_LABELS[to]}
                </DropdownMenuItem>
              ))}
              {editable && (
                <>
                  {next.length > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuItem onSelect={() => setForm({ booking: b })}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                </>
              )}
              {deletable && (
                <DropdownMenuItem destructive onSelect={() => setDeleting(b)}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const filtersActive = ["q", "status", "from", "to", "source", "technician", "customer_id"].some((k) => !!p[k]);

  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Bookings"
        description="Appointments entered by staff or from a confirmed inquiry. Completing a visit updates the customer's status."
        actions={
          tab === "bookings" ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  const { page: _p, page_size: _s, sort: _so, order: _o, ...filters } = list.requestParams;
                  void downloadCsv("/bookings/export.csv", filters, "celie-bookings.csv").catch((e) => notifyError(e, "Export failed"));
                }}
              >
                <Download /> Export CSV
              </Button>
              {canWrite && (
                <Button onClick={() => setForm({ booking: null, customerId: p.customer_id ?? null })}>
                  <Plus /> New booking
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList className="gap-4">
          <TabsTrigger value="bookings">Bookings</TabsTrigger>
          <TabsTrigger value="services">Services &amp; prices</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "services" ? (
        <ServicesPanel />
      ) : (
        <div className="space-y-3">
          {warnings && (
            <Notice tone="warning" title="Saved, with a possible overlap" icon={<AlertTriangle />}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-muted-foreground">{warnings.label}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {warnings.lines.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-muted-foreground">The booking was kept. Reschedule or change the technician if needed.</p>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => setWarnings(null)}>
                  <X />
                </Button>
              </div>
            </Notice>
          )}
          {hint && (
            <Notice tone="info" title="Campaign follow-up">
              <div className="flex items-start justify-between gap-3">
                <p>
                  {hint.text}{" "}
                  {hint.campaignId && (
                    <Link to={`/campaigns/${hint.campaignId}`} className="font-medium text-cherry hover:underline">
                      Open the campaign
                    </Link>
                  )}
                </p>
                <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => setHint(null)}>
                  <X />
                </Button>
              </div>
            </Notice>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={upcoming ? "upcoming" : "all"} onValueChange={(v) => list.setParam("view", v === "all" ? "all" : undefined)}>
              <TabsList className="gap-3">
                <TabsTrigger value="upcoming" className="text-xs">
                  Upcoming
                </TabsTrigger>
                <TabsTrigger value="all" className="text-xs">
                  All
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {upcoming && <span className="text-[11.5px] text-muted-foreground">Requested and confirmed bookings from now on, soonest first.</span>}
            {p.customer_id && (
              <Badge tone="info" className="gap-1.5">
                One customer
                <button type="button" aria-label="Show all customers" onClick={() => list.setParam("customer_id", undefined)}>
                  <X />
                </button>
              </Badge>
            )}
          </div>

          <FilterBar
            q={p.q}
            onQueryChange={(v) => list.setParam("q", v)}
            searchPlaceholder="Customer, service or technician…"
            onReset={filtersActive ? () => list.setParams({ q: undefined, status: undefined, from: undefined, to: undefined, source: undefined, technician: undefined, customer_id: undefined }) : undefined}
            filters={[
              { key: "status", label: "statuses", value: p.status, options: upcoming ? STATUS_FILTERS.slice(1, 3) : STATUS_FILTERS, onChange: (v) => list.setParam("status", v) },
              { key: "source", label: "sources", value: p.source, options: enumOptions(BOOKING_SOURCES, BOOKING_SOURCE_LABELS), onChange: (v) => list.setParam("source", v) },
            ]}
          >
            <DebouncedInput value={p.technician} onChange={(v) => list.setParam("technician", v)} placeholder="Technician (exact)" className="w-full sm:w-40" />
            <div className="flex items-center gap-1.5">
              <Input type="date" aria-label="From date" value={p.from ?? ""} onChange={(e) => list.setParam("from", e.target.value || undefined)} className="w-36" />
              <span className="text-xs text-muted-foreground">to</span>
              <Input type="date" aria-label="To date" value={p.to ?? ""} min={p.from} onChange={(e) => list.setParam("to", e.target.value || undefined)} className="w-36" />
            </div>
          </FilterBar>

          <DataTable
            columns={columns}
            rows={list.rows}
            rowKey={(r) => r.id}
            loading={list.isLoading}
            onRowClick={canWrite ? (r) => r.status !== "completed" && setForm({ booking: r }) : undefined}
            sort={p.sort}
            order={p.order as "asc" | "desc" | undefined}
            onSortChange={(sort, order) => list.setParams({ sort, order })}
            empty={
              <EmptyState
                icon={<CalendarDays />}
                title={filtersActive ? "No bookings match" : upcoming ? "Nothing coming up" : "No bookings yet"}
                description={filtersActive ? "Clear the filters to see more." : upcoming ? "Switch to All to see past bookings." : "Bookings appear here once staff enter them."}
                action={
                  canWrite && !filtersActive ? (
                    <Button onClick={() => setForm({ booking: null })}>
                      <Plus /> New booking
                    </Button>
                  ) : undefined
                }
              />
            }
          />
          {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}
        </div>
      )}

      <BookingFormDialog open={!!form} onOpenChange={(o) => !o && setForm(null)} booking={form?.booking ?? null} initialCustomerId={form?.customerId ?? null} onSaved={onSaved} />
      <StatusDialog
        change={statusChange}
        onOpenChange={(o) => !o && setStatusChange(null)}
        onSubmit={async (v) => {
          if (!statusChange) return;
          await changeStatus.mutateAsync({ booking: statusChange.booking, to: statusChange.to, ...v, fromDialog: true });
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this booking?"
        description={deleting ? `${bookingLabel(deleting)}. Use Cancel instead if the customer cancelled; deleting removes it from reports.` : undefined}
        confirmLabel="Delete booking"
        destructive
        onConfirm={async () => {
          if (deleting) await remove.mutateAsync(deleting);
        }}
      />
    </>
  );
}

function DebouncedInput({ value, onChange, placeholder, className }: { value: string | undefined; onChange: (v: string | undefined) => void; placeholder: string; className?: string }) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  useEffect(() => {
    if ((value ?? "") === text) return;
    const t = setTimeout(() => onChange(text.trim() || undefined), 400);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={className} />;
}

function StatusDialog({
  change,
  onOpenChange,
  onSubmit,
}: {
  change: { booking: BookingRow; to: BookingStatus } | null;
  onOpenChange: (o: boolean) => void;
  onSubmit: (v: { price_final?: number | null; reason?: string | null }) => Promise<void>;
}) {
  const [price, setPrice] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const b = change?.booking;
  const to = change?.to;

  useEffect(() => {
    if (!b) return;
    setPrice(String(b.price_final ?? b.price_quoted ?? ""));
    setReason("");
    setError(null);
  }, [b, to]);

  const completing = to === "completed";
  const priceNum = price.trim() === "" ? null : Math.round(Number(price));
  const priceValid = priceNum === null || (Number.isFinite(priceNum) && priceNum >= 0);

  return (
    <Dialog open={!!change} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent size="sm">
        <form
          className="contents"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await onSubmit(completing ? { price_final: priceNum, reason: reason.trim() || null } : { reason: reason.trim() || null });
              onOpenChange(false);
            } catch (err) {
              setError(err instanceof ApiError ? err.message : "Could not change the status");
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{completing ? "Mark booking completed" : to === "cancelled" ? "Cancel booking" : "Mark as no-show"}</DialogTitle>
            {b && <DialogDescription>{bookingLabel(b)}</DialogDescription>}
          </DialogHeader>
          <div className="space-y-3">
            {completing && (
              <FormField
                label="Final price (VND)"
                htmlFor="st-price"
                hint={priceNum != null && priceValid ? `${formatVND(priceNum)}${b?.price_quoted != null ? ` · quoted ${formatVND(b.price_quoted)}` : ""}` : "What the customer actually paid."}
                error={priceValid ? undefined : "Enter a whole amount of 0 or more"}
              >
                <Input id="st-price" type="number" inputMode="numeric" min={0} step={1000} value={price} onChange={(e) => setPrice(e.target.value)} autoFocus />
              </FormField>
            )}
            <FormField label={completing ? "Note (optional)" : "Reason (optional)"} htmlFor="st-reason" hint="Added to the booking notes.">
              <Input id="st-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
            </FormField>
            {completing && b?.campaign_enrollment_id && (
              <Notice tone="info">This booking is part of a campaign. Cashback is calculated on the campaign page, not here.</Notice>
            )}
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Back
            </Button>
            <Button type="submit" variant={completing ? "default" : "destructive"} loading={busy} disabled={!priceValid}>
              {completing ? "Mark completed" : to === "cancelled" ? "Cancel booking" : "Mark no-show"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
