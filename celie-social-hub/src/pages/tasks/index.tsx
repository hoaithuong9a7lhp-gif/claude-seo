import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, ListChecks, MoreHorizontal, Plus, RefreshCw, UserRound } from "lucide-react";
import { PRIORITIES, TASK_CATEGORIES, TASK_STATUSES, type TaskCategory } from "@shared/constants";
import { humanize } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { PageHeader } from "@/components/data/PageHeader";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { FilterBar } from "@/components/data/FilterBar";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { DateText } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enumOptions } from "@/hooks/useListQuery";
import { apiDelete, apiList, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { addDaysToDate, formatLongDay, formatShortDate, todayStudio } from "@/lib/dates";
import { useUserOptions } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { TaskFormDialog, TaskNotesDialog } from "./TaskDialogs";
import { TemplatesPanel } from "./TemplatesPanel";
import { CATEGORY_LABELS, HUMAN_NOTES, type Task, type TasksResponse } from "./types";

const RANGES = [
  { value: "day", label: "Day plan" },
  { value: "open", label: "All open" },
  { value: "overdue", label: "Overdue" },
];

export default function TasksPage() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") === "templates" ? "templates" : "plan";
  const canManage = can("tasks:manage");

  const setParams = (values: Record<string, string | undefined>) =>
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(values)) {
          if (v === undefined || v === "") next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Daily tasks"
        description="The team's daily work plan, built from templates each morning. A person does every task. The hub never messages customers or posts to personal profiles."
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v === "plan" ? undefined : v })} className="mb-5">
        <TabsList>
          <TabsTrigger value="plan">Work plan</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "plan" ? <PlanView sp={sp} setParams={setParams} /> : <TemplatesPanel canManage={canManage} />}
    </>
  );
}

function PlanView({ sp, setParams }: { sp: URLSearchParams; setParams: (v: Record<string, string | undefined>) => void }) {
  const { can, me } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const users = useUserOptions();
  const today = todayStudio();
  const date = sp.get("date") || today;
  const range = sp.get("range") || "day";
  const filters = {
    assigned_to: sp.get("assigned_to") ?? undefined,
    category: sp.get("category") ?? undefined,
    priority: sp.get("priority") ?? undefined,
    status: sp.get("status") ?? undefined,
  };
  const params = { date, range: range === "day" ? undefined : range, ...filters };
  const queryKey = ["/tasks", params] as const;
  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiList<Task>("/tasks", params, signal) as unknown as Promise<TasksResponse>,
    placeholderData: keepPreviousData,
  });
  const canManage = data?.permissions.can_manage ?? can("tasks:manage");
  const canWrite = can("tasks:write");

  const [adding, setAdding] = useState(false);
  const [notesFor, setNotesFor] = useState<{ task: Task; skip: boolean } | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["/tasks"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => apiPatch<Task>(`/tasks/${id}`, body),
    onMutate: async ({ id, body }) => {
      await qc.cancelQueries({ queryKey });
      const prev = qc.getQueryData<TasksResponse>(queryKey);
      if (prev) qc.setQueryData<TasksResponse>(queryKey, { ...prev, data: prev.data.map((t) => (t.id === id ? ({ ...t, ...body } as Task) : t)) });
      return { prev };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev);
      notifyError(err, "Could not update the task");
    },
    onSettled: invalidate,
  });

  const generate = useMutation({
    mutationFn: () => apiPost<{ date: string; created: number; skipped: { template_id: string; reason: string }[] }>("/tasks/generate", { date }),
    onSuccess: (r) => {
      notifySuccess(
        r.created ? `${r.created} task${r.created === 1 ? "" : "s"} added to ${formatShortDate(r.date)}` : "No new tasks",
        r.created ? undefined : "Templates already ran for this day, are not scheduled, or have nothing pending.",
      );
      setGenerateOpen(false);
      invalidate();
    },
    onError: (e) => notifyError(e, "Could not generate the plan"),
  });

  const remove = useMutation({
    mutationFn: (t: Task) => apiDelete(`/tasks/${t.id}`),
    onSuccess: () => {
      notifySuccess("Task deleted");
      setDeleting(null);
      invalidate();
    },
    onError: (e) => notifyError(e, "Could not delete the task"),
  });

  const userOptions = useMemo(
    () => [
      { value: "me", label: "Assigned to me" },
      { value: "unassigned", label: "Unassigned" },
      ...(users.data ?? []).filter((u) => u.id !== me?.user.id).map((u) => ({ value: u.id, label: u.display_name })),
    ],
    [users.data, me?.user.id],
  );
  const filtersActive = Object.values(filters).some(Boolean);
  const tasks = data?.data ?? [];
  const summary = data?.summary;
  const pct = summary && summary.total > 0 ? Math.round((summary.done / summary.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-border bg-surface">
            <Button variant="ghost" size="icon-sm" aria-label="Previous day" onClick={() => setParams({ date: addDaysToDate(date, -1) })}>
              <ChevronLeft />
            </Button>
            <label className="relative flex items-center">
              <span className="sr-only">Plan date</span>
              <Input
                type="date"
                value={date}
                onChange={(e) => e.target.value && setParams({ date: e.target.value === today ? undefined : e.target.value })}
                className="h-8 w-[9.5rem] border-0 bg-transparent text-center shadow-none focus-visible:ring-0"
              />
            </label>
            <Button variant="ghost" size="icon-sm" aria-label="Next day" onClick={() => setParams({ date: addDaysToDate(date, 1) })}>
              <ChevronRight />
            </Button>
          </div>
          {date !== today && (
            <Button variant="outline" size="sm" onClick={() => setParams({ date: undefined })}>
              Today
            </Button>
          )}
          <Tabs value={range} onValueChange={(v) => setParams({ range: v === "day" ? undefined : v })}>
            <TabsList>
              {RANGES.map((r) => (
                <TabsTrigger key={r.value} value={r.value}>
                  {r.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <Button variant="outline" onClick={() => setGenerateOpen(true)}>
              <RefreshCw /> Generate plan
            </Button>
          )}
          {canWrite && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add task
            </Button>
          )}
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {range === "day" ? (
          <>
            Plan for <span className="font-medium text-foreground">{formatLongDay(date)}</span>
            {date === today && " (today)"}
          </>
        ) : range === "open" ? (
          <>All open tasks up to {formatLongDay(date)}</>
        ) : (
          <>Open tasks from days before {formatLongDay(date)}</>
        )}
      </p>

      {summary && (
        <KpiStrip className="lg:grid-cols-5">
          <KpiTile label={range === "day" ? "Planned" : "Shown"} value={formatNumber(summary.total)} hint={range === "day" && summary.total > 0 ? `${pct}% complete` : undefined} />
          <KpiTile label="Done" value={formatNumber(summary.done)} />
          <KpiTile label="Open" value={formatNumber(summary.open)} />
          <KpiTile label="Skipped" value={formatNumber(summary.skipped)} />
          <button type="button" className="text-left" onClick={() => setParams({ range: "overdue" })} disabled={summary.overdue === 0}>
            <KpiTile
              label="Overdue from earlier days"
              value={<span className={cn(summary.overdue > 0 && "text-danger")}>{formatNumber(summary.overdue)}</span>}
              hint={summary.overdue > 0 ? "Show overdue" : "Nothing carried over"}
              className={summary.overdue > 0 ? "hover:bg-accent/60" : undefined}
            />
          </button>
        </KpiStrip>
      )}

      <Notice tone="policy" title="Every task is done by a person">
        Posts to personal profiles, follow-up messages and creator checks are never automated. Follow-ups are created only for customers who agreed to be contacted, and only on the channels they chose.
      </Notice>

      <FilterBar
        onReset={filtersActive ? () => setParams({ assigned_to: undefined, category: undefined, priority: undefined, status: undefined }) : undefined}
        filters={[
          { key: "assigned_to", label: "people", value: filters.assigned_to, options: userOptions, onChange: (v) => setParams({ assigned_to: v }) },
          { key: "category", label: "categories", value: filters.category, options: enumOptions(TASK_CATEGORIES, CATEGORY_LABELS), onChange: (v) => setParams({ category: v }) },
          { key: "status", label: "statuses", value: filters.status, options: enumOptions(TASK_STATUSES), onChange: (v) => setParams({ status: v }) },
          { key: "priority", label: "priorities", value: filters.priority, options: enumOptions(PRIORITIES), onChange: (v) => setParams({ priority: v }) },
        ]}
      />

      {error ? (
        <Notice tone="danger" title="Tasks could not load">
          {error instanceof Error ? error.message : "Unexpected error"}
        </Notice>
      ) : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListChecks />}
            title={filtersActive ? "No tasks match these filters" : range === "overdue" ? "Nothing overdue" : "No tasks planned"}
            description={
              filtersActive
                ? "Clear the filters to see the whole plan."
                : range === "day"
                  ? canManage
                    ? "Generate the plan from the templates, or add a one-off task."
                    : "The plan is generated each morning. You can add your own task."
                  : undefined
            }
            action={
              !filtersActive && range === "day" && canManage ? (
                <Button variant="outline" onClick={() => setGenerateOpen(true)}>
                  <RefreshCw /> Generate plan
                </Button>
              ) : undefined
            }
            className="py-12"
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {tasks.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                showDate={range !== "day"}
                canWrite={canWrite && (canManage || !t.assigned_to || t.assigned_to === me?.user.id)}
                canManage={canManage}
                isMine={t.assigned_to === me?.user.id}
                onOpen={() => t.link_path && navigate(t.link_path)}
                onStatus={(status) => update.mutate({ id: t.id, body: { status } })}
                onSkip={() => setNotesFor({ task: t, skip: true })}
                onNotes={() => setNotesFor({ task: t, skip: false })}
                onClaim={() => update.mutate({ id: t.id, body: { assigned_to: me?.user.id } })}
                onDelete={() => setDeleting(t)}
              />
            ))}
          </ul>
        </Card>
      )}

      <TaskFormDialog open={adding} onOpenChange={setAdding} date={date} canAssignOthers={canManage} onSaved={invalidate} />
      <TaskNotesDialog
        state={notesFor}
        onOpenChange={(o) => !o && setNotesFor(null)}
        onSave={(task, notes, skip) =>
          update.mutate({ id: task.id, body: skip ? { status: "skipped", notes } : { notes } }, { onSuccess: () => setNotesFor(null) })
        }
        saving={update.isPending}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this task?"
        description={deleting ? `"${deleting.title}" will be removed. Generated tasks cannot be deleted; skip them instead.` : undefined}
        confirmLabel="Delete task"
        destructive
        onConfirm={() => (deleting ? remove.mutateAsync(deleting) : undefined)}
      />
      <ConfirmDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        title={`Generate the plan for ${formatShortDate(date)}?`}
        description="Every enabled template that runs on this day adds its task. You can run this again safely, because templates that already ran are skipped. Follow-up tasks are created only for customers who agreed to be contacted."
        confirmLabel="Generate plan"
        onConfirm={() => generate.mutateAsync()}
      />
    </div>
  );
}

function TaskRow({
  task: t,
  showDate,
  canWrite,
  canManage,
  isMine,
  onOpen,
  onStatus,
  onSkip,
  onNotes,
  onClaim,
  onDelete,
}: {
  task: Task;
  showDate: boolean;
  canWrite: boolean;
  canManage: boolean;
  isMine: boolean;
  onOpen: () => void;
  onStatus: (s: Task["status"]) => void;
  onSkip: () => void;
  onNotes: () => void;
  onClaim: () => void;
  onDelete: () => void;
}) {
  const done = t.status === "done";
  const closed = done || t.status === "skipped";
  const note = HUMAN_NOTES[t.category as TaskCategory];
  return (
    <li className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3", closed && "bg-cream/40")}>
      <Checkbox
        className="mt-0.5"
        checked={done}
        disabled={!canWrite || t.status === "skipped"}
        onCheckedChange={() => onStatus(done ? "todo" : "done")}
        aria-label={done ? `Mark "${t.title}" as not done` : `Mark "${t.title}" as done`}
      />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={onOpen}
            disabled={!t.link_path}
            className={cn("min-w-0 truncate text-left text-sm font-medium", closed ? "text-muted-foreground" : "text-foreground", done && "line-through", t.link_path && "hover:text-cherry hover:underline")}
          >
            {t.title}
          </button>
          {t.priority === "high" && !closed && <StatusBadge status="high" label="High priority" />}
          {t.status === "in_progress" && <StatusBadge status="in_progress" />}
          {t.status === "skipped" && <StatusBadge status="skipped" />}
        </div>
        {t.description && <p className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground">{t.description}</p>}
        {note && !closed && <p className="mt-1 text-[11.5px] text-olive">{note}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
          <span>{CATEGORY_LABELS[t.category as TaskCategory] ?? humanize(t.category)}</span>
          {t.related_count ? <span className="num">· {formatNumber(t.related_count)} pending</span> : null}
          {showDate && (
            <span className="inline-flex items-center gap-1">
              · <CalendarDays className="size-3" /> {formatShortDate(t.task_date)}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            · <UserRound className="size-3" /> {t.assigned_to_name ?? <em className="not-italic text-warning">Unassigned</em>}
          </span>
          {t.generated_by === "user" ? <span>· Added by hand</span> : null}
          {done && t.completed_by_name && (
            <span>
              · Done by {t.completed_by_name} <DateText value={t.completed_at} relative />
            </span>
          )}
        </div>
        {t.notes && <p className="mt-1.5 rounded-sm border-l-2 border-border-strong bg-cream/60 px-2 py-1 text-[12px] text-foreground">{t.notes}</p>}
      </div>
      <div className="flex items-center gap-1">
        {canWrite && t.status === "todo" && (
          <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => onStatus("in_progress")}>
            Start
          </Button>
        )}
        {canWrite && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${t.title}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {!t.assigned_to && <DropdownMenuItem onSelect={onClaim}>Assign to me</DropdownMenuItem>}
              {t.status !== "done" && <DropdownMenuItem onSelect={() => onStatus("done")}>Mark done</DropdownMenuItem>}
              {t.status === "todo" && <DropdownMenuItem onSelect={() => onStatus("in_progress")}>Start</DropdownMenuItem>}
              {!closed && <DropdownMenuItem onSelect={onSkip}>Skip with a reason…</DropdownMenuItem>}
              {closed && <DropdownMenuItem onSelect={() => onStatus("todo")}>Reopen</DropdownMenuItem>}
              <DropdownMenuItem onSelect={onNotes}>{t.notes ? "Edit note…" : "Add note…"}</DropdownMenuItem>
              {t.generated_by === "user" && (canManage || isMine) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-danger" onSelect={onDelete}>
                    Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  );
}
