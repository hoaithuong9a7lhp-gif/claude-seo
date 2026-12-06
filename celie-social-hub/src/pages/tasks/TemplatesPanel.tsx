import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PRIORITIES, TASK_CATEGORIES, TASK_RECURRENCES, type TaskCategory } from "@shared/constants";
import { humanize } from "@/lib/i18n";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FormField, FormGrid, FormSection } from "@/components/data/FormField";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { enumOptions } from "@/hooks/useListQuery";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { useUserOptions } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { CATEGORY_LABELS, WEEKDAY_OPTIONS, recurrenceLabel, type RoleOption, type TaskTemplate } from "./types";

const TEMPLATES_KEY = ["/task-templates"] as const;
const RECURRENCE_LABELS = { daily: "Every day", weekdays: "Weekdays (Mon–Fri)", weekly: "Once a week" };

export function TemplatesPanel({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: TEMPLATES_KEY, queryFn: () => apiGet<TaskTemplate[]>("/task-templates") });
  const [editing, setEditing] = useState<TaskTemplate | "new" | null>(null);
  const [deleting, setDeleting] = useState<TaskTemplate | null>(null);

  const toggle = useMutation({
    mutationFn: (t: TaskTemplate) => apiPatch(`/task-templates/${t.id}`, { enabled: !t.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
    onError: (e) => notifyError(e, "Could not update the template"),
  });
  const remove = useMutation({
    mutationFn: (t: TaskTemplate) => apiDelete(`/task-templates/${t.id}`),
    onSuccess: () => {
      notifySuccess("Template deleted");
      void qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
    },
    onError: (e) => notifyError(e, "Could not delete the template"),
  });

  const columns: Column<TaskTemplate>[] = [
    {
      key: "title",
      header: "Template",
      cell: (t) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{t.title}</div>
          <div className="truncate text-[11.5px] text-muted-foreground">{CATEGORY_LABELS[t.category as TaskCategory] ?? humanize(t.category)}</div>
        </div>
      ),
    },
    { key: "recurrence", header: "Runs", cell: (t) => <span className="whitespace-nowrap">{recurrenceLabel(t)}</span> },
    {
      key: "assignee",
      header: "Assigned to",
      cell: (t) => <span className="text-muted-foreground">{t.assignee_user_name ?? (t.assignee_role_name ? `${t.assignee_role_name} (least busy)` : "Unassigned")}</span>,
      className: "hidden md:table-cell",
      headerClassName: "hidden md:table-cell",
    },
    {
      key: "pending",
      header: "When",
      cell: (t) => <span className="text-muted-foreground">{t.category === "manual_posting" ? "Per scheduled post" : t.only_when_pending ? "Only if work is waiting" : "Always"}</span>,
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    { key: "priority", header: "Priority", cell: (t) => <StatusBadge status={t.priority} />, className: "hidden sm:table-cell", headerClassName: "hidden sm:table-cell" },
    {
      key: "enabled",
      header: "Enabled",
      cell: (t) =>
        canManage ? (
          <Switch checked={t.enabled} onCheckedChange={() => toggle.mutate(t)} aria-label={`${t.enabled ? "Disable" : "Enable"} ${t.title}`} onClick={(e) => e.stopPropagation()} />
        ) : (
          <StatusBadge status={t.enabled ? "active" : "disabled"} label={t.enabled ? "On" : "Off"} />
        ),
    },
    ...(canManage
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            cell: (t: TaskTemplate) => (
              <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}>
                  <Pencil />
                </Button>
                {t.id !== "tt_manual" && (
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${t.title}`} onClick={() => setDeleting(t)}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ),
          } satisfies Column<TaskTemplate>,
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Each morning at 00:05 (studio time) every enabled template that runs that day adds one task. Templates marked "only if work is waiting" are skipped when there is nothing to do. Customer follow-ups add one task per consenting customer who is due.
        </p>
        {canManage && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> New template
          </Button>
        )}
      </div>
      {!canManage && <Notice tone="info">Only task managers can change templates.</Notice>}
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(t) => t.id}
        loading={isLoading}
        onRowClick={canManage ? (t) => setEditing(t) : undefined}
        empty={<EmptyState title="No templates" description="Create a template to plan recurring work." />}
      />
      <TemplateDialog
        template={editing === "new" ? null : editing}
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this template?"
        description="Tasks it already created stay on the plan. To pause it instead, switch it off."
        confirmLabel="Delete template"
        destructive
        onConfirm={() => (deleting ? remove.mutateAsync(deleting) : undefined)}
      />
    </div>
  );
}

interface TemplateForm {
  title: string;
  description: string;
  category: string;
  recurrence: string;
  weekday: string;
  assignee_role_id: string;
  assignee_user_id: string;
  target_count: string;
  only_when_pending: boolean;
  priority: string;
  enabled: boolean;
  sort_order: string;
}

function toForm(t: TaskTemplate | null): TemplateForm {
  return {
    title: t?.title ?? "",
    description: t?.description ?? "",
    category: t?.category ?? "other",
    recurrence: t?.recurrence ?? "daily",
    weekday: t?.weekday !== null && t?.weekday !== undefined ? String(t.weekday) : "1",
    assignee_role_id: t?.assignee_role_id ?? "",
    assignee_user_id: t?.assignee_user_id ?? "",
    target_count: t?.target_count ? String(t.target_count) : "",
    only_when_pending: t?.only_when_pending ?? true,
    priority: t?.priority ?? "normal",
    enabled: t?.enabled ?? true,
    sort_order: String(t?.sort_order ?? 100),
  };
}

function TemplateDialog({ template, open, onOpenChange, onSaved }: { template: TaskTemplate | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const users = useUserOptions();
  const roles = useQuery({ queryKey: ["/roles"], queryFn: () => apiGet<RoleOption[]>("/roles"), staleTime: 5 * 60_000, enabled: open });
  const [f, setF] = useState<TemplateForm>(() => toForm(template));
  const set = <K extends keyof TemplateForm>(k: K, v: TemplateForm[K]) => setF((p) => ({ ...p, [k]: v }));
  useEffect(() => {
    if (open) setF(toForm(template));
  }, [open, template]);

  const isManual = f.category === "manual_posting";
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title.trim(),
        description: f.description.trim() || null,
        category: f.category,
        recurrence: f.recurrence,
        weekday: f.recurrence === "weekly" ? Number(f.weekday) : null,
        assignee_role_id: f.assignee_role_id || null,
        assignee_user_id: f.assignee_user_id || null,
        target_count: f.target_count ? Number(f.target_count) : null,
        only_when_pending: f.only_when_pending,
        priority: f.priority,
        enabled: f.enabled,
        sort_order: Number(f.sort_order) || 0,
      };
      return template ? apiPatch(`/task-templates/${template.id}`, body) : apiPost("/task-templates", body);
    },
    onSuccess: () => {
      notifySuccess(template ? "Template saved" : "Template created");
      onSaved();
    },
    onError: (e) => notifyError(e, "Could not save the template"),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{template ? "Edit template" : "New task template"}</DialogTitle>
            <DialogDescription>Templates describe recurring work for people. They never perform the work.</DialogDescription>
          </DialogHeader>
          <FormSection title="Task">
            <FormField label="Title" htmlFor="tt-title" required>
              <Input id="tt-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={200} required />
            </FormField>
            <FormField label="Instructions" htmlFor="tt-desc" hint="Shown on every task this template creates.">
              <Textarea id="tt-desc" value={f.description} onChange={(e) => set("description", e.target.value)} rows={3} maxLength={2000} />
            </FormField>
            <FormGrid>
              <FormField label="Category" htmlFor="tt-cat" hint="The category decides which queue is checked for waiting work.">
                <SelectField id="tt-cat" value={f.category} onValueChange={(v) => set("category", v ?? "other")} options={enumOptions(TASK_CATEGORIES, CATEGORY_LABELS)} disabled={template?.id === "tt_manual"} />
              </FormField>
              <FormField label="Priority" htmlFor="tt-priority">
                <SelectField id="tt-priority" value={f.priority} onValueChange={(v) => set("priority", v ?? "normal")} options={enumOptions(PRIORITIES)} />
              </FormField>
            </FormGrid>
          </FormSection>
          <FormSection title="Schedule">
            <FormGrid cols={3}>
              <FormField label="Runs" htmlFor="tt-rec">
                <SelectField id="tt-rec" value={f.recurrence} onValueChange={(v) => set("recurrence", v ?? "daily")} options={enumOptions(TASK_RECURRENCES, RECURRENCE_LABELS)} />
              </FormField>
              {f.recurrence === "weekly" && (
                <FormField label="Day" htmlFor="tt-weekday">
                  <SelectField id="tt-weekday" value={f.weekday} onValueChange={(v) => set("weekday", v ?? "1")} options={WEEKDAY_OPTIONS} />
                </FormField>
              )}
              <FormField label="Order" htmlFor="tt-order" hint="Lower numbers come first">
                <Input id="tt-order" type="number" min={0} max={10000} value={f.sort_order} onChange={(e) => set("sort_order", e.target.value)} />
              </FormField>
            </FormGrid>
            {!isManual && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={f.only_when_pending} onCheckedChange={(v) => set("only_when_pending", v === true)} className="mt-0.5" />
                <span>
                  Only create the task when work is waiting
                  <span className="block text-xs text-muted-foreground">For example, skip "Review content" when nothing is in review.</span>
                </span>
              </label>
            )}
            {isManual && <Notice tone="policy">Manual posting tasks are created for each approved post scheduled to a human-operated profile, not by the daily run.</Notice>}
          </FormSection>
          <FormSection title="Assignment">
            <FormGrid>
              <FormField label="Role" htmlFor="tt-role" hint="Goes to the active person in this role with the fewest open tasks.">
                <SelectField
                  id="tt-role"
                  value={f.assignee_role_id}
                  onValueChange={(v) => set("assignee_role_id", v ?? "")}
                  options={(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
                  emptyLabel="No role"
                />
              </FormField>
              <FormField label="Specific person" htmlFor="tt-user" hint="Overrides the role while this person is active.">
                <SelectField
                  id="tt-user"
                  value={f.assignee_user_id}
                  onValueChange={(v) => set("assignee_user_id", v ?? "")}
                  options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name }))}
                  emptyLabel="Anyone in the role"
                />
              </FormField>
              <FormField label="Daily target" htmlFor="tt-target" hint="Optional, e.g. 2 drafts a day">
                <Input id="tt-target" type="number" min={1} max={100} value={f.target_count} onChange={(e) => set("target_count", e.target.value)} />
              </FormField>
            </FormGrid>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.enabled} onCheckedChange={(v) => set("enabled", v)} /> Enabled
            </label>
          </FormSection>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!f.title.trim()}>
              {template ? "Save template" : "Create template"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
