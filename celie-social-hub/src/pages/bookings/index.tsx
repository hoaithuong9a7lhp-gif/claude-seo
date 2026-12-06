import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, Download, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import { BOOKING_SOURCES } from "@shared/constants";
import { humanize, t, tServer } from "@/lib/i18n";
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
  { value: "requested,confirmed", label: t("Requested or confirmed") },
  { value: "requested", label: humanize("requested") },
  { value: "confirmed", label: humanize("confirmed") },
  { value: "completed", label: humanize("completed") },
  { value: "cancelled", label: humanize("cancelled") },
  { value: "no_show", label: t("No-show") },
];

/** Toast after a status change from the actions menu or the status dialog. */
const STATUS_CHANGED: Record<BookingStatus, string> = {
  requested: t("Booking moved back to requested"),
  confirmed: t("Booking confirmed"),
  completed: t("Booking completed"),
  cancelled: t("Booking cancelled"),
  no_show: t("Booking marked as no-show"),
};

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
      notifySuccess(STATUS_CHANGED[v.to], v.booking.customer_name ?? undefined);
      if (res.hint) setHint({ text: res.hint, campaignId: res.data.campaign_id });
    },
    // The status dialog shows its own error inline.
    onError: (e, v) => !v.fromDialog && notifyError(e, t("Could not change the status")),
  });

  const remove = useMutation({
    mutationFn: (b: BookingRow) => apiDelete(`/bookings/${b.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/bookings"] });
      notifySuccess(t("Booking deleted"));
    },
    onError: (e) => notifyError(e, t("Could not delete the booking")),
  });

  const onSaved = (r: BookingSaved) => {
    notifySuccess(r.created ? t("Booking created") : t("Booking updated"), bookingLabel(r.booking));
    setWarnings(r.warnings.length ? { label: bookingLabel(r.booking), lines: r.warnings } : null);
  };

  const columns: Column<BookingRow>[] = [
    {
      key: "when",
      header: t("When"),
      sortKey: "scheduled_at",
      cell: (b) => (
        <div className="whitespace-nowrap">
          <DateText value={b.scheduled_at} withTime={false} className="text-foreground" />
          <div className="num text-[11.5px] text-muted-foreground">
            {formatTime(b.scheduled_at)} · {t("{n} min", { n: b.duration_min })}
          </div>
        </div>
      ),
    },
    {
      key: "customer",
      header: t("Customer"),
      cell: (b) =>
        b.customer_id ? (
          <Link to={`/customers/${b.customer_id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-foreground hover:text-cherry hover:underline">
            {b.customer_name ?? t("Customer")}
          </Link>
        ) : (
          <span className="text-muted-foreground">{t("Walk-in (no record)")}</span>
        ),
    },
    {
      key: "service",
      header: t("Service"),
      cell: (b) => (
        <span className="flex items-center gap-1.5">
          <span className="line-clamp-1">{b.service_name}</span>
          {b.campaign_enrollment_id && <Badge tone="info">{t("Campaign")}</Badge>}
        </span>
      ),
    },
    { key: "tech", header: t("Technician"), cell: (b) => b.technician ?? <span className="text-subtle">—</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    { key: "status", header: t("Status"), sortKey: "status", cell: (b) => <StatusBadge status={b.status} /> },
    {
      key: "source",
      header: t("Via"),
      cell: (b) => <span className="text-muted-foreground">{BOOKING_SOURCE_LABELS[b.source] ?? humanize(b.source)}</span>,
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    {
      key: "price",
      header: t("Price"),
      cell: (b) =>
        b.price_final != null ? (
          <MoneyText value={b.price_final} />
        ) : (
          <span title={t("Quoted")}>
            <MoneyText value={b.price_quoted} className="text-muted-foreground" />
          </span>
        ),
      className: "text-right",
      headerClassName: "text-right",
    },
    {
      key: "actions",
      header: <span className="sr-only">{t("Actions")}</span>,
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
              <Button variant="ghost" size="icon-sm" aria-label={t("Actions for {name}", { name: bookingLabel(b) })} onClick={(e) => e.stopPropagation()}>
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
                    <Pencil /> {t("Edit")}
                  </DropdownMenuItem>
                </>
              )}
              {deletable && (
                <DropdownMenuItem destructive onSelect={() => setDeleting(b)}>
                  <Trash2 /> {t("Delete")}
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
        eyebrow={t("Operations")}
        title={t("Bookings")}
        description={t("Appointments entered by staff or from a confirmed inquiry. Completing a visit updates the customer's status.")}
        actions={
          tab === "bookings" ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  const { page: _p, page_size: _s, sort: _so, order: _o, ...filters } = list.requestParams;
                  void downloadCsv("/bookings/export.csv", filters, "celie-bookings.csv").catch((e) => notifyError(e, t("Export failed")));
                }}
              >
                <Download /> {t("Export CSV")}
              </Button>
              {canWrite && (
                <Button onClick={() => setForm({ booking: null, customerId: p.customer_id ?? null })}>
                  <Plus /> {t("New booking")}
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList className="gap-4">
          <TabsTrigger value="bookings">{t("Bookings")}</TabsTrigger>
          <TabsTrigger value="services">{t("Services & prices")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "services" ? (
        <ServicesPanel />
      ) : (
        <div className="space-y-3">
          {warnings && (
            <Notice tone="warning" title={t("Saved, with a possible overlap")} icon={<AlertTriangle />}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-muted-foreground">{warnings.label}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {warnings.lines.map((w) => (
                      <li key={w}>{tServer(w)}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-muted-foreground">{t("The booking was kept. Reschedule or change the technician if needed.")}</p>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label={t("Dismiss")} onClick={() => setWarnings(null)}>
                  <X />
                </Button>
              </div>
            </Notice>
          )}
          {hint && (
            <Notice tone="info" title={t("Campaign follow-up")}>
              <div className="flex items-start justify-between gap-3">
                <p>
                  {tServer(hint.text)}{" "}
                  {hint.campaignId && (
                    <Link to={`/campaigns/${hint.campaignId}`} className="font-medium text-cherry hover:underline">
                      {t("Open the campaign")}
                    </Link>
                  )}
                </p>
                <Button size="icon-sm" variant="ghost" aria-label={t("Dismiss")} onClick={() => setHint(null)}>
                  <X />
                </Button>
              </div>
            </Notice>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={upcoming ? "upcoming" : "all"} onValueChange={(v) => list.setParam("view", v === "all" ? "all" : undefined)}>
              <TabsList className="gap-3">
                <TabsTrigger value="upcoming" className="text-xs">
                  {t("Upcoming")}
                </TabsTrigger>
                <TabsTrigger value="all" className="text-xs">
                  {t("All")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {upcoming && <span className="text-[11.5px] text-muted-foreground">{t("Requested and confirmed bookings from now on, soonest first.")}</span>}
            {p.customer_id && (
              <Badge tone="info" className="gap-1.5">
                {t("One customer")}
                <button type="button" aria-label={t("Show all customers")} onClick={() => list.setParam("customer_id", undefined)}>
                  <X />
                </button>
              </Badge>
            )}
          </div>

          <FilterBar
            q={p.q}
            onQueryChange={(v) => list.setParam("q", v)}
            searchPlaceholder={t("Customer, service or technician…")}
            onReset={filtersActive ? () => list.setParams({ q: undefined, status: undefined, from: undefined, to: undefined, source: undefined, technician: undefined, customer_id: undefined }) : undefined}
            filters={[
              { key: "status", label: t("Status"), value: p.status, options: upcoming ? STATUS_FILTERS.slice(1, 3) : STATUS_FILTERS, onChange: (v) => list.setParam("status", v) },
              { key: "source", label: t("Source"), value: p.source, options: enumOptions(BOOKING_SOURCES, BOOKING_SOURCE_LABELS), onChange: (v) => list.setParam("source", v) },
            ]}
          >
            <DebouncedInput value={p.technician} onChange={(v) => list.setParam("technician", v)} placeholder={t("Technician (exact)")} className="w-full sm:w-40" />
            <div className="flex items-center gap-1.5">
              <Input type="date" aria-label={t("From date")} value={p.from ?? ""} onChange={(e) => list.setParam("from", e.target.value || undefined)} className="w-36" />
              <span className="text-xs text-muted-foreground">{t("to")}</span>
              <Input type="date" aria-label={t("To date")} value={p.to ?? ""} min={p.from} onChange={(e) => list.setParam("to", e.target.value || undefined)} className="w-36" />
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
                title={filtersActive ? t("No bookings match") : upcoming ? t("Nothing coming up") : t("No bookings yet")}
                description={filtersActive ? t("Clear the filters to see more.") : upcoming ? t("Switch to All to see past bookings.") : t("Bookings appear here once staff enter them.")}
                action={
                  canWrite && !filtersActive ? (
                    <Button onClick={() => setForm({ booking: null })}>
                      <Plus /> {t("New booking")}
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
        title={t("Delete this booking?")}
        description={deleting ? t("{booking}. Use Cancel instead if the customer cancelled; deleting removes it from reports.", { booking: bookingLabel(deleting) }) : undefined}
        confirmLabel={t("Delete booking")}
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
    const timer = setTimeout(() => onChange(text.trim() || undefined), 400);
    return () => clearTimeout(timer);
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
              setError(err instanceof ApiError ? err.message : t("Could not change the status"));
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{completing ? t("Mark booking completed") : to === "cancelled" ? t("Cancel booking") : t("Mark as no-show")}</DialogTitle>
            {b && <DialogDescription>{bookingLabel(b)}</DialogDescription>}
          </DialogHeader>
          <div className="space-y-3">
            {completing && (
              <FormField
                label={t("Final price (VND)")}
                htmlFor="st-price"
                hint={priceNum != null && priceValid ? `${formatVND(priceNum)}${b?.price_quoted != null ? ` · ${t("quoted {price}", { price: formatVND(b.price_quoted) })}` : ""}` : t("What the customer actually paid.")}
                error={priceValid ? undefined : t("Enter a whole amount of 0 or more")}
              >
                <Input id="st-price" type="number" inputMode="numeric" min={0} step={1000} value={price} onChange={(e) => setPrice(e.target.value)} autoFocus />
              </FormField>
            )}
            <FormField label={completing ? t("Note (optional)") : t("Reason (optional)")} htmlFor="st-reason" hint={t("Added to the booking notes.")}>
              <Input id="st-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
            </FormField>
            {completing && b?.campaign_enrollment_id && (
              <Notice tone="info">{t("This booking is part of a campaign. Cashback is calculated on the campaign page, not here.")}</Notice>
            )}
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {t("Back")}
            </Button>
            <Button type="submit" variant={completing ? "default" : "destructive"} loading={busy} disabled={!priceValid}>
              {completing ? t("Mark completed") : to === "cancelled" ? t("Cancel booking") : t("Mark no-show")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
