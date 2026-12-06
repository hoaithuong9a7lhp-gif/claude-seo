import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, ListChecks, MoreHorizontal, Plus, RefreshCw, UserRound } from "lucide-react";
import { PRIORITIES, TASK_CATEGORIES, TASK_STATUSES, type TaskCategory } from "@shared/constants";
import { humanize, t, tn, tServer, tx } from "@/lib/i18n";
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
  { value: "day", label: t("Day plan") },
  { value: "open", label: t("All open") },
  { value: "overdue", label: t("Overdue") },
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
        eyebrow={t("Operations")}
        title={t("Daily tasks")}
        description={t("The team's daily work plan, built from templates each morning. A person does every task. The hub never messages customers or posts to personal profiles.")}
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v === "plan" ? undefined : v })} className="mb-5">
        <TabsList>
          <TabsTrigger value="plan">{t("Work plan")}</TabsTrigger>
          <TabsTrigger value="templates">{t("Templates")}</TabsTrigger>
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
      if (prev) qc.setQueryData<TasksResponse>(queryKey, { ...prev, data: prev.data.map((task) => (task.id === id ? ({ ...task, ...body } as Task) : task)) });
      return { prev };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev);
      notifyError(err, t("Could not update the task"));
    },
    onSettled: invalidate,
  });

  const generate = useMutation({
    mutationFn: () => apiPost<{ date: string; created: number; skipped: { template_id: string; reason: string }[] }>("/tasks/generate", { date }),
    onSuccess: (r) => {
      notifySuccess(
        r.created ? tn(r.created, "{n} task added to {date}", "{n} tasks added to {date}", { date: formatShortDate(r.date) }) : t("No new tasks"),
        r.created ? undefined : t("Templates already ran for this day, are not scheduled, or have nothing pending."),
      );
      setGenerateOpen(false);
      invalidate();
    },
    onError: (e) => notifyError(e, t("Could not generate the plan")),
  });

  const remove = useMutation({
    mutationFn: (task: Task) => apiDelete(`/tasks/${task.id}`),
    onSuccess: () => {
      notifySuccess(t("Task deleted"));
      setDeleting(null);
      invalidate();
    },
    onError: (e) => notifyError(e, t("Could not delete the task")),
  });

  const userOptions = useMemo(
    () => [
      { value: "me", label: t("Assigned to me") },
      { value: "unassigned", label: t("Unassigned") },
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
            <Button variant="ghost" size="icon-sm" aria-label={t("Previous day")} onClick={() => setParams({ date: addDaysToDate(date, -1) })}>
              <ChevronLeft />
            </Button>
            <label className="relative flex items-center">
              <span className="sr-only">{t("Plan date")}</span>
              <Input
                type="date"
                value={date}
                onChange={(e) => e.target.value && setParams({ date: e.target.value === today ? undefined : e.target.value })}
                className="h-8 w-[9.5rem] border-0 bg-transparent text-center shadow-none focus-visible:ring-0"
              />
            </label>
            <Button variant="ghost" size="icon-sm" aria-label={t("Next day")} onClick={() => setParams({ date: addDaysToDate(date, 1) })}>
              <ChevronRight />
            </Button>
          </div>
          {date !== today && (
            <Button variant="outline" size="sm" onClick={() => setParams({ date: undefined })}>
              {t("Today")}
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
              <RefreshCw /> {t("Generate plan")}
            </Button>
          )}
          {canWrite && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> {t("Add task")}
            </Button>
          )}
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {range === "day" ? (
          <>
            {tx("Plan for {date}", { date: <span className="font-medium text-foreground">{formatLongDay(date)}</span> })}
            {date === today && ` ${t("(today)")}`}
          </>
        ) : range === "open" ? (
          <>{t("All open tasks up to {date}", { date: formatLongDay(date) })}</>
        ) : (
          <>{t("Open tasks from days before {date}", { date: formatLongDay(date) })}</>
        )}
      </p>

      {summary && (
        <KpiStrip className="lg:grid-cols-5">
          <KpiTile label={range === "day" ? t("Planned") : t("Shown")} value={formatNumber(summary.total)} hint={range === "day" && summary.total > 0 ? t("{pct}% complete", { pct }) : undefined} />
          <KpiTile label={t("Done")} value={formatNumber(summary.done)} />
          <KpiTile label={t("Still open")} value={formatNumber(summary.open)} />
          <KpiTile label={t("Skipped")} value={formatNumber(summary.skipped)} />
          <button type="button" className="text-left" onClick={() => setParams({ range: "overdue" })} disabled={summary.overdue === 0}>
            <KpiTile
              label={t("Overdue from earlier days")}
              value={<span className={cn(summary.overdue > 0 && "text-danger")}>{formatNumber(summary.overdue)}</span>}
              hint={summary.overdue > 0 ? t("Show overdue") : t("Nothing carried over")}
              className={summary.overdue > 0 ? "hover:bg-accent/60" : undefined}
            />
          </button>
        </KpiStrip>
      )}

      <Notice tone="policy" title={t("Every task is done by a person")}>
        {t("Posts to personal profiles, follow-up messages and creator checks are never automated. Follow-ups are created only for customers who agreed to be contacted, and only on the channels they chose.")}
      </Notice>

      <FilterBar
        onReset={filtersActive ? () => setParams({ assigned_to: undefined, category: undefined, priority: undefined, status: undefined }) : undefined}
        filters={[
          { key: "assigned_to", label: t("Assignee"), value: filters.assigned_to, options: userOptions, onChange: (v) => setParams({ assigned_to: v }) },
          { key: "category", label: t("Category"), value: filters.category, options: enumOptions(TASK_CATEGORIES, CATEGORY_LABELS), onChange: (v) => setParams({ category: v }) },
          { key: "status", label: t("Status"), value: filters.status, options: enumOptions(TASK_STATUSES), onChange: (v) => setParams({ status: v }) },
          { key: "priority", label: t("Priority"), value: filters.priority, options: enumOptions(PRIORITIES), onChange: (v) => setParams({ priority: v }) },
        ]}
      />

      {error ? (
        <Notice tone="danger" title={t("Tasks could not load")}>
          {error instanceof Error ? error.message : t("Unexpected error")}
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
            title={filtersActive ? t("No tasks match these filters") : range === "overdue" ? t("Nothing overdue") : t("No tasks planned")}
            description={
              filtersActive
                ? t("Clear the filters to see the whole plan.")
                : range === "day"
                  ? canManage
                    ? t("Generate the plan from the templates, or add a one-off task.")
                    : t("The plan is generated each morning. You can add your own task.")
                  : undefined
            }
            action={
              !filtersActive && range === "day" && canManage ? (
                <Button variant="outline" onClick={() => setGenerateOpen(true)}>
                  <RefreshCw /> {t("Generate plan")}
                </Button>
              ) : undefined
            }
            className="py-12"
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                showDate={range !== "day"}
                canWrite={canWrite && (canManage || !task.assigned_to || task.assigned_to === me?.user.id)}
                canManage={canManage}
                isMine={task.assigned_to === me?.user.id}
                onOpen={() => task.link_path && navigate(task.link_path)}
                onStatus={(status) => update.mutate({ id: task.id, body: { status } })}
                onSkip={() => setNotesFor({ task, skip: true })}
                onNotes={() => setNotesFor({ task, skip: false })}
                onClaim={() => update.mutate({ id: task.id, body: { assigned_to: me?.user.id } })}
                onDelete={() => setDeleting(task)}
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
        title={t("Delete this task?")}
        description={deleting ? t('"{title}" will be removed. Generated tasks cannot be deleted; skip them instead.', { title: tServer(deleting.title) }) : undefined}
        confirmLabel={t("Delete task")}
        destructive
        onConfirm={() => (deleting ? remove.mutateAsync(deleting) : undefined)}
      />
      <ConfirmDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        title={t("Generate the plan for {date}?", { date: formatShortDate(date) })}
        description={t("Every enabled template that runs on this day adds its task. You can run this again safely, because templates that already ran are skipped. Follow-up tasks are created only for customers who agreed to be contacted.")}
        confirmLabel={t("Generate plan")}
        onConfirm={() => generate.mutateAsync()}
      />
    </div>
  );
}

function TaskRow({
  task,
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
  const done = task.status === "done";
  const closed = done || task.status === "skipped";
  const note = HUMAN_NOTES[task.category as TaskCategory];
  return (
    <li className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3", closed && "bg-cream/40")}>
      <Checkbox
        className="mt-0.5"
        checked={done}
        disabled={!canWrite || task.status === "skipped"}
        onCheckedChange={() => onStatus(done ? "todo" : "done")}
        aria-label={done ? t('Mark "{title}" as not done', { title: tServer(task.title) }) : t('Mark "{title}" as done', { title: tServer(task.title) })}
      />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={onOpen}
            disabled={!task.link_path}
            className={cn("min-w-0 truncate text-left text-sm font-medium", closed ? "text-muted-foreground" : "text-foreground", done && "line-through", task.link_path && "hover:text-cherry hover:underline")}
          >
            {tServer(task.title)}
          </button>
          {task.priority === "high" && !closed && <StatusBadge status="high" label={t("High priority")} />}
          {task.status === "in_progress" && <StatusBadge status="in_progress" />}
          {task.status === "skipped" && <StatusBadge status="skipped" />}
        </div>
        {task.description && <p className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground">{tServer(task.description)}</p>}
        {note && !closed && <p className="mt-1 text-[11.5px] text-olive">{note}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
          <span>{CATEGORY_LABELS[task.category as TaskCategory] ?? humanize(task.category)}</span>
          {task.related_count ? <span className="num">· {t("{n} pending", { n: formatNumber(task.related_count) })}</span> : null}
          {showDate && (
            <span className="inline-flex items-center gap-1">
              · <CalendarDays className="size-3" /> {formatShortDate(task.task_date)}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            · <UserRound className="size-3" /> {task.assigned_to_name ?? <em className="not-italic text-warning">{t("Unassigned")}</em>}
          </span>
          {task.generated_by === "user" ? <span>· {t("Added by hand")}</span> : null}
          {done && task.completed_by_name && (
            <span>
              · {t("Done by {name}", { name: task.completed_by_name })} <DateText value={task.completed_at} relative />
            </span>
          )}
        </div>
        {task.notes && <p className="mt-1.5 rounded-sm border-l-2 border-border-strong bg-cream/60 px-2 py-1 text-[12px] text-foreground">{task.notes}</p>}
      </div>
      <div className="flex items-center gap-1">
        {canWrite && task.status === "todo" && (
          <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => onStatus("in_progress")}>
            {t("Start")}
          </Button>
        )}
        {canWrite && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("Actions for {name}", { name: tServer(task.title) })}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {!task.assigned_to && <DropdownMenuItem onSelect={onClaim}>{t("Assign to me")}</DropdownMenuItem>}
              {task.status !== "done" && <DropdownMenuItem onSelect={() => onStatus("done")}>{t("Mark done")}</DropdownMenuItem>}
              {task.status === "todo" && <DropdownMenuItem onSelect={() => onStatus("in_progress")}>{t("Start")}</DropdownMenuItem>}
              {!closed && <DropdownMenuItem onSelect={onSkip}>{t("Skip with a reason…")}</DropdownMenuItem>}
              {closed && <DropdownMenuItem onSelect={() => onStatus("todo")}>{t("Reopen")}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={onNotes}>{task.notes ? t("Edit note…") : t("Add note…")}</DropdownMenuItem>
              {task.generated_by === "user" && (canManage || isMine) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-danger" onSelect={onDelete}>
                    {t("Delete")}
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
