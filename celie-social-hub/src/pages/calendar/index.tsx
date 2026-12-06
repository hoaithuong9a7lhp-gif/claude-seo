import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { EVENT_TYPES, type ContentPillar } from "@shared/constants";
import { PILLAR_LABELS, humanize, t } from "@/lib/i18n";
import { PageHeader } from "@/components/data/PageHeader";
import { StatusBadge, statusTone } from "@/components/data/StatusBadge";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { SelectField } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { enumOptions } from "@/hooks/useListQuery";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { addDaysToDate, formatLongDay, formatMonthYear, formatTime, fromLocalInput, monthGrid, studioDateOf, studioDayStartIso, toLocalInput, todayStudio, weekdayNamesMonFirst } from "@/lib/dates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn, pluralize } from "@/lib/utils";

interface CalContent {
  id: string;
  title: string;
  status: string;
  pillar: string;
  format: string;
  scheduled_at: string;
  target_profile_ids: string[];
}
interface CalEvent {
  id: string;
  title: string;
  event_type: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  notes: string | null;
}
interface CalCampaign {
  id: string;
  name: string;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
}
interface CalendarData {
  content: CalContent[];
  events: CalEvent[];
  campaigns: CalCampaign[];
}

const WEEKDAYS = weekdayNamesMonFirst();

const dayOf = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : studioDateOf(v));

const TONE_BAR: Record<string, string> = {
  success: "border-l-olive",
  info: "border-l-ink-blue",
  warning: "border-l-ochre",
  danger: "border-l-danger",
  muted: "border-l-border-strong",
  neutral: "border-l-border-strong",
  brand: "border-l-cherry",
};

function parseMonth(v: string | null): { y: number; m: number } {
  const match = v?.match(/^(\d{4})-(\d{2})$/);
  if (match) return { y: Number(match[1]), m: Number(match[2]) - 1 };
  const today = todayStudio();
  return { y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 };
}
const monthKey = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;

type DayItem =
  | { kind: "content"; sort: string; item: CalContent }
  | { kind: "event"; sort: string; item: CalEvent }
  | { kind: "campaign"; sort: string; item: CalCampaign; edge: "start" | "end" | "mid" | "single" };

export default function CalendarPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { y, m } = parseMonth(params.get("month"));
  const days = useMemo(() => monthGrid(y, m), [y, m]);
  const from = days[0];
  const to = days[days.length - 1];
  const today = todayStudio();
  const [view, setView] = useState<"month" | "agenda">(() => (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches ? "month" : "agenda"));
  const [dayOpen, setDayOpen] = useState<string | null>(null);
  const [eventDialog, setEventDialog] = useState<{ event: CalEvent | null; date: string } | null>(null);

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ["calendar", from, to],
    queryFn: () => apiGet<CalendarData>("/calendar", { from, to }),
    placeholderData: (prev) => prev,
  });

  const byDay = useMemo(() => {
    const map = new Map<string, DayItem[]>();
    const push = (d: string, it: DayItem) => {
      if (d < from || d > to) return;
      const list = map.get(d) ?? [];
      list.push(it);
      map.set(d, list);
    };
    for (const c of data?.content ?? []) if (c.scheduled_at) push(dayOf(c.scheduled_at), { kind: "content", sort: c.scheduled_at, item: c });
    for (const e of data?.events ?? []) {
      const start = dayOf(e.starts_at);
      const end = e.ends_at ? dayOf(e.ends_at) : start;
      for (let d = start < from ? from : start; d <= end && d <= to; d = addDaysToDate(d, 1)) push(d, { kind: "event", sort: e.all_day ? "0" : e.starts_at, item: e });
    }
    for (const k of data?.campaigns ?? []) {
      if (!k.starts_at) continue;
      const start = dayOf(k.starts_at);
      const end = k.ends_at ? dayOf(k.ends_at) : start;
      for (let d = start < from ? from : start; d <= end && d <= to; d = addDaysToDate(d, 1)) {
        const edge = start === end ? "single" : d === start ? "start" : d === end ? "end" : "mid";
        push(d, { kind: "campaign", sort: "", item: k, edge });
      }
    }
    for (const list of map.values()) list.sort((a, b) => (a.kind === "campaign" ? -1 : b.kind === "campaign" ? 1 : a.sort.localeCompare(b.sort)));
    return map;
  }, [data, from, to]);

  const go = (delta: number) => {
    const d = new Date(Date.UTC(y, m + delta, 1));
    setParams({ month: monthKey(d.getUTCFullYear(), d.getUTCMonth()) }, { replace: true });
  };
  const monthTitle = formatMonthYear(y, m);
  const inMonth = (d: string) => Number(d.slice(5, 7)) - 1 === m;
  const canWrite = can("calendar:write");

  const openItem = (it: DayItem) => {
    if (it.kind === "content") navigate(`/content/${it.item.id}`);
    else if (it.kind === "event") setEventDialog({ event: it.item, date: dayOf(it.item.starts_at) });
    else navigate(`/campaigns/${it.item.id}`);
  };

  return (
    <>
      <PageHeader
        eyebrow={t("Social")}
        title={t("Content calendar")}
        description={t("Scheduled posts, shoots and campaign windows in studio time (Asia/Ho Chi Minh).")}
        actions={
          canWrite ? (
            <Button onClick={() => setEventDialog({ event: null, date: today })}>
              <Plus /> {t("Add event")}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => go(-1)} aria-label={t("Previous month")}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" onClick={() => go(1)} aria-label={t("Next month")}>
            <ChevronRight />
          </Button>
          <h2 className="display ml-1 text-xl" aria-live="polite">
            {monthTitle}
          </h2>
          <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
            {t("Today")}
          </Button>
          {isFetching && !isLoading && <span className="eyebrow animate-pulse">{t("Updating")}</span>}
        </div>
        <div className="flex items-center gap-4">
          <Legend />
          <Tabs value={view} onValueChange={(v) => setView(v as "month" | "agenda")}>
            <TabsList className="border-b-0">
              <TabsTrigger value="month">{t("Month")}</TabsTrigger>
              <TabsTrigger value="agenda">{t("Agenda")}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {error ? (
        <Notice tone="danger" title={t("The calendar could not load")}>
          {error instanceof Error ? error.message : t("Unexpected error")}
        </Notice>
      ) : isLoading ? (
        <Skeleton className="h-[640px] w-full" />
      ) : view === "month" ? (
        <div className="overflow-hidden rounded-md border border-border bg-surface">
          <div className="grid grid-cols-7 border-b border-border bg-background">
            {WEEKDAYS.map((d) => (
              <div key={d} className="eyebrow px-2 py-1.5">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d, i) => {
              const items = byDay.get(d) ?? [];
              const visible = items.slice(0, 4);
              const more = items.length - visible.length;
              return (
                <div
                  key={d}
                  className={cn(
                    "group relative min-h-28 border-border p-1.5",
                    i % 7 !== 6 && "border-r",
                    i < 35 && "border-b",
                    !inMonth(d) && "bg-background/70",
                  )}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setDayOpen(d)}
                      className={cn(
                        "num flex size-6 items-center justify-center rounded-full text-xs hover:bg-accent",
                        d === today ? "bg-cherry font-semibold text-cream hover:bg-cherry-dark" : inMonth(d) ? "text-foreground" : "text-subtle",
                      )}
                      aria-label={t("Open {day}", { day: formatLongDay(d) })}
                    >
                      {Number(d.slice(8, 10))}
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => setEventDialog({ event: null, date: d })}
                        className="rounded-sm p-0.5 text-subtle opacity-0 hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={t("Add event on {day}", { day: formatLongDay(d) })}
                      >
                        <Plus className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <ul className="space-y-0.5">
                    {visible.map((it) => (
                      <li key={`${it.kind}-${it.item.id}`}>
                        <CellItem it={it} weekStart={i % 7 === 0} onClick={() => openItem(it)} />
                      </li>
                    ))}
                  </ul>
                  {more > 0 && (
                    <button type="button" onClick={() => setDayOpen(d)} className="mt-0.5 px-1 text-[11px] text-muted-foreground hover:text-foreground">
                      {t("+{n} more", { n: more })}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <Agenda days={days.filter(inMonth)} byDay={byDay} today={today} onOpen={openItem} />
      )}

      <Sheet open={!!dayOpen} onOpenChange={(o) => !o && setDayOpen(null)}>
        <SheetContent width="md">
          <SheetHeader>
            <SheetTitle>{dayOpen ? formatLongDay(dayOpen) : ""}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            {dayOpen && (byDay.get(dayOpen) ?? []).length === 0 ? (
              <EmptyState icon={<CalendarDays />} title={t("Nothing planned")} className="py-10" />
            ) : (
              <ul className="space-y-2">
                {(dayOpen ? byDay.get(dayOpen) ?? [] : []).map((it) => (
                  <li key={`${it.kind}-${it.item.id}`}>
                    <AgendaRow it={it} onClick={() => openItem(it)} />
                  </li>
                ))}
              </ul>
            )}
            {canWrite && dayOpen && (
              <Button variant="outline" size="sm" className="mt-4" onClick={() => setEventDialog({ event: null, date: dayOpen })}>
                <Plus /> {t("Add event on this day")}
              </Button>
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>

      <EventDialog state={eventDialog} onClose={() => setEventDialog(null)} canWrite={canWrite} />
    </>
  );
}

function Legend() {
  return (
    <ul className="hidden items-center gap-3 text-[11.5px] text-muted-foreground lg:flex">
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-1 rounded-full bg-ink-blue" aria-hidden /> {t("Scheduled post")}
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-1 rounded-full bg-olive" aria-hidden /> {t("Published")}
      </li>
      <li className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-xs border border-espresso/30 bg-cream-dark" aria-hidden /> {t("Event")}
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-1.5 w-4 rounded-full bg-cherry/70" aria-hidden /> {t("Campaign")}
      </li>
    </ul>
  );
}

function CellItem({ it, onClick, weekStart }: { it: DayItem; onClick: () => void; weekStart?: boolean }) {
  if (it.kind === "campaign") {
    return (
      <button
        type="button"
        onClick={onClick}
        title={it.item.name}
        className={cn(
          "relative block h-4 truncate bg-cherry/75 px-1.5 text-left text-[10.5px] font-medium leading-4 text-cream hover:bg-cherry",
          // Bars bleed through the cell padding so a multi-day campaign reads as one continuous band.
          it.edge === "start" && "-mr-1.5 w-[calc(100%+0.375rem)] rounded-l-full",
          it.edge === "mid" && "-mx-1.5 w-[calc(100%+0.75rem)]",
          it.edge === "end" && "-ml-1.5 w-[calc(100%+0.375rem)] rounded-r-full",
          it.edge === "single" && "w-full rounded-full",
          (it.edge === "mid" || it.edge === "end") && !weekStart ? "text-transparent" : "",
        )}
      >
        {it.item.name}
      </button>
    );
  }
  if (it.kind === "event") {
    return (
      <button
        type="button"
        onClick={onClick}
        title={it.item.title}
        className="flex w-full items-center gap-1 truncate rounded-xs border border-espresso/15 bg-cream-dark px-1 py-px text-left text-[11px] text-espresso hover:border-espresso/40"
      >
        {!it.item.all_day && <span className="num shrink-0 text-muted-foreground">{formatTime(it.item.starts_at)}</span>}
        <span className="truncate">{it.item.title}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${it.item.title} · ${humanize(it.item.status)}`}
      className={cn("flex w-full items-center gap-1 truncate border-l-2 py-px pl-1.5 pr-1 text-left text-[11px] hover:bg-accent", TONE_BAR[statusTone(it.item.status)])}
    >
      <span className="num shrink-0 text-muted-foreground">{formatTime(it.item.scheduled_at)}</span>
      <span className="truncate text-foreground">{it.item.title}</span>
    </button>
  );
}

function AgendaRow({ it, onClick }: { it: DayItem; onClick: () => void }) {
  const base = "flex w-full items-start gap-3 rounded-md border border-border bg-surface px-3 py-2 text-left hover:border-border-strong";
  if (it.kind === "content") {
    return (
      <button type="button" onClick={onClick} className={cn(base, "border-l-2", TONE_BAR[statusTone(it.item.status)])}>
        <span className="num w-12 shrink-0 pt-px text-xs text-muted-foreground">{formatTime(it.item.scheduled_at)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{it.item.title}</span>
          <span className="block text-[11.5px] text-muted-foreground">
            {PILLAR_LABELS[it.item.pillar as ContentPillar] ?? humanize(it.item.pillar)} · {humanize(it.item.format)} · {pluralize(it.item.target_profile_ids.length, "profile")}
          </span>
        </span>
        <StatusBadge status={it.item.status} />
      </button>
    );
  }
  if (it.kind === "event") {
    return (
      <button type="button" onClick={onClick} className={base}>
        <span className="num w-12 shrink-0 pt-px text-xs text-muted-foreground">{it.item.all_day ? t("All day") : formatTime(it.item.starts_at)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{it.item.title}</span>
          <span className="block text-[11.5px] text-muted-foreground">{humanize(it.item.event_type)}</span>
        </span>
      </button>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cn(base, "border-l-2 border-l-cherry")}>
      <span className="w-12 shrink-0 pt-px text-xs text-muted-foreground">{t("Campaign")}</span>
      <span className="min-w-0 flex-1 truncate text-sm">{it.item.name}</span>
      <StatusBadge status={it.item.status} />
    </button>
  );
}

function Agenda({ days, byDay, today, onOpen }: { days: string[]; byDay: Map<string, DayItem[]>; today: string; onOpen: (it: DayItem) => void }) {
  const withItems = days.filter((d) => (byDay.get(d) ?? []).some((i) => i.kind !== "campaign" || i.edge === "start" || i.edge === "single" || d === days[0]));
  if (withItems.length === 0) return <EmptyState icon={<CalendarDays />} title={t("Nothing scheduled this month")} description={t("Approved content appears here once it is scheduled.")} />;
  return (
    <ol className="space-y-5">
      {withItems.map((d) => (
        <li key={d} className="grid gap-2 md:grid-cols-[11rem_minmax(0,1fr)]">
          <div className={cn("pt-2 text-sm", d === today ? "font-semibold text-cherry" : "text-muted-foreground")}>
            {formatLongDay(d).replace(/,? \d{4}$/, "")}
            {d === today && <span className="eyebrow ml-2 text-cherry">{t("Today")}</span>}
          </div>
          <ul className="space-y-1.5">
            {(byDay.get(d) ?? [])
              .filter((i) => i.kind !== "campaign" || i.edge === "start" || i.edge === "single" || d === days[0])
              .map((it) => (
                <li key={`${it.kind}-${it.item.id}`}>
                  <AgendaRow it={it} onClick={() => onOpen(it)} />
                </li>
              ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function EventDialog({ state, onClose, canWrite }: { state: { event: CalEvent | null; date: string } | null; onClose: () => void; canWrite: boolean }) {
  const qc = useQueryClient();
  const ev = state?.event ?? null;
  const [title, setTitle] = useState("");
  const [type, setType] = useState("other");
  const [allDay, setAllDay] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!state) return;
    const e = state.event;
    setTitle(e?.title ?? "");
    setType(e?.event_type ?? "shoot");
    setAllDay(e?.all_day ?? false);
    setStartDate(e ? dayOf(e.starts_at) : state.date);
    setEndDate(e?.ends_at ? dayOf(e.ends_at) : "");
    setStart(e ? toLocalInput(e.starts_at) : `${state.date}T10:00`);
    setEnd(e?.ends_at ? toLocalInput(e.ends_at) : "");
    setNotes(e?.notes ?? "");
  }, [state]);

  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ["calendar"] });
    notifySuccess(msg);
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        event_type: type,
        all_day: allDay,
        starts_at: allDay ? studioDayStartIso(startDate) : fromLocalInput(start),
        ends_at: allDay ? (endDate && endDate !== startDate ? studioDayStartIso(endDate) : null) : end ? fromLocalInput(end) : null,
        notes: notes.trim() || null,
      };
      return ev ? apiPatch(`/calendar/events/${ev.id}`, body) : apiPost("/calendar/events", body);
    },
    onSuccess: () => done(ev ? t("Event updated") : t("Event added")),
    onError: (e) => notifyError(e, t("Could not save the event")),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/calendar/events/${ev!.id}`),
    onSuccess: () => done(t("Event deleted")),
    onError: (e) => notifyError(e, t("Could not delete")),
  });

  const valid = title.trim() && (allDay ? !!startDate && (!endDate || endDate >= startDate) : !!fromLocalInput(start) && (!end || end >= start));

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{ev ? (canWrite ? t("Edit event") : ev.title) : t("Add event")}</DialogTitle>
          <DialogDescription>{t("Shoots, launches, holidays and meetings that shape the posting plan. Times are studio time.")}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={!canWrite} className="space-y-3.5">
          <FormField label={t("Title")} htmlFor="ev-title" required>
            <Input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
          </FormField>
          <FormGrid>
            <FormField label={t("Type")} htmlFor="ev-type">
              <SelectField id="ev-type" value={type} onValueChange={(v) => setType(v ?? "other")} options={enumOptions(EVENT_TYPES)} disabled={!canWrite} />
            </FormField>
            <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
              <Switch checked={allDay} onCheckedChange={setAllDay} disabled={!canWrite} /> {t("All day")}
            </label>
            {allDay ? (
              <>
                <FormField label={t("Starts")} htmlFor="ev-sd" required>
                  <Input id="ev-sd" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </FormField>
                <FormField label={t("Ends (optional)")} htmlFor="ev-ed">
                  <Input id="ev-ed" type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
                </FormField>
              </>
            ) : (
              <>
                <FormField label={t("Starts")} htmlFor="ev-s" required>
                  <Input id="ev-s" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
                </FormField>
                <FormField label={t("Ends (optional)")} htmlFor="ev-e">
                  <Input id="ev-e" type="datetime-local" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
                </FormField>
              </>
            )}
          </FormGrid>
          <FormField label={t("Notes")} htmlFor="ev-notes">
            <Textarea id="ev-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </FormField>
        </fieldset>
        <DialogFooter className={cn(ev && canWrite && "sm:justify-between")}>
          {ev && canWrite && (
            <Button variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> {t("Delete")}
            </Button>
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              {canWrite ? t("Cancel") : t("Close")}
            </Button>
            {canWrite && (
              <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!valid}>
                {ev ? t("Save") : t("Add event")}
              </Button>
            )}
          </div>
        </DialogFooter>
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("Delete this event?")}
          confirmLabel={t("Delete")}
          destructive
          onConfirm={() => remove.mutateAsync()}
        />
      </DialogContent>
    </Dialog>
  );
}
