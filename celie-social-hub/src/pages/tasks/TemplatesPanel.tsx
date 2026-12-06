import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PRIORITIES, TASK_CATEGORIES, TASK_RECURRENCES, type TaskCategory } from "@shared/constants";
import { humanize, t, tServer } from "@/lib/i18n";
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
const RECURRENCE_LABELS = { daily: t("Every day"), weekdays: t("Weekdays (Mon–Fri)"), weekly: t("Once a week") };

export function TemplatesPanel({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: TEMPLATES_KEY, queryFn: () => apiGet<TaskTemplate[]>("/task-templates") });
  const [editing, setEditing] = useState<TaskTemplate | "new" | null>(null);
  const [deleting, setDeleting] = useState<TaskTemplate | null>(null);

  const toggle = useMutation({
    mutationFn: (tpl: TaskTemplate) => apiPatch(`/task-templates/${tpl.id}`, { enabled: !tpl.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
    onError: (e) => notifyError(e, t("Could not update the template")),
  });
  const remove = useMutation({
    mutationFn: (tpl: TaskTemplate) => apiDelete(`/task-templates/${tpl.id}`),
    onSuccess: () => {
      notifySuccess(t("Template deleted"));
      void qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
    },
    onError: (e) => notifyError(e, t("Could not delete the template")),
  });

  const columns: Column<TaskTemplate>[] = [
    {
      key: "title",
      header: t("Template"),
      cell: (tpl) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{tServer(tpl.title)}</div>
          <div className="truncate text-[11.5px] text-muted-foreground">{CATEGORY_LABELS[tpl.category as TaskCategory] ?? humanize(tpl.category)}</div>
        </div>
      ),
    },
    { key: "recurrence", header: t("Runs"), cell: (tpl) => <span className="whitespace-nowrap">{recurrenceLabel(tpl)}</span> },
    {
      key: "assignee",
      header: t("Assigned to"),
      cell: (tpl) => (
        <span className="text-muted-foreground">
          {tpl.assignee_user_name ?? (tpl.assignee_role_name ? t("{role} (least busy)", { role: tServer(tpl.assignee_role_name) }) : t("Unassigned"))}
        </span>
      ),
      className: "hidden md:table-cell",
      headerClassName: "hidden md:table-cell",
    },
    {
      key: "pending",
      header: t("When"),
      cell: (tpl) => (
        <span className="text-muted-foreground">{tpl.category === "manual_posting" ? t("Per scheduled post") : tpl.only_when_pending ? t("Only if work is waiting") : t("Always")}</span>
      ),
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    { key: "priority", header: t("Priority"), cell: (tpl) => <StatusBadge status={tpl.priority} />, className: "hidden sm:table-cell", headerClassName: "hidden sm:table-cell" },
    {
      key: "enabled",
      header: t("Enabled"),
      cell: (tpl) =>
        canManage ? (
          <Switch
            checked={tpl.enabled}
            onCheckedChange={() => toggle.mutate(tpl)}
            aria-label={tpl.enabled ? t("Disable {name}", { name: tServer(tpl.title) }) : t("Enable {name}", { name: tServer(tpl.title) })}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <StatusBadge status={tpl.enabled ? "active" : "disabled"} label={tpl.enabled ? t("On") : t("Off")} />
        ),
    },
    ...(canManage
      ? [
          {
            key: "actions",
            header: <span className="sr-only">{t("Actions")}</span>,
            cell: (tpl: TaskTemplate) => (
              <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon-sm" aria-label={t("Edit {name}", { name: tServer(tpl.title) })} onClick={() => setEditing(tpl)}>
                  <Pencil />
                </Button>
                {tpl.id !== "tt_manual" && (
                  <Button variant="ghost" size="icon-sm" aria-label={t("Delete {name}", { name: tServer(tpl.title) })} onClick={() => setDeleting(tpl)}>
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
          {t('Each morning at 00:05 (studio time) every enabled template that runs that day adds one task. Templates marked "only if work is waiting" are skipped when there is nothing to do. Customer follow-ups add one task per consenting customer who is due.')}
        </p>
        {canManage && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> {t("New template")}
          </Button>
        )}
      </div>
      {!canManage && <Notice tone="info">{t("Only task managers can change templates.")}</Notice>}
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(tpl) => tpl.id}
        loading={isLoading}
        onRowClick={canManage ? (tpl) => setEditing(tpl) : undefined}
        empty={<EmptyState title={t("No templates")} description={t("Create a template to plan recurring work.")} />}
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
        title={t("Delete this template?")}
        description={t("Tasks it already created stay on the plan. To pause it instead, switch it off.")}
        confirmLabel={t("Delete template")}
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

function toForm(tpl: TaskTemplate | null): TemplateForm {
  return {
    title: tpl?.title ?? "",
    description: tpl?.description ?? "",
    category: tpl?.category ?? "other",
    recurrence: tpl?.recurrence ?? "daily",
    weekday: tpl?.weekday !== null && tpl?.weekday !== undefined ? String(tpl.weekday) : "1",
    assignee_role_id: tpl?.assignee_role_id ?? "",
    assignee_user_id: tpl?.assignee_user_id ?? "",
    target_count: tpl?.target_count ? String(tpl.target_count) : "",
    only_when_pending: tpl?.only_when_pending ?? true,
    priority: tpl?.priority ?? "normal",
    enabled: tpl?.enabled ?? true,
    sort_order: String(tpl?.sort_order ?? 100),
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
      notifySuccess(template ? t("Template saved") : t("Template created"));
      onSaved();
    },
    onError: (e) => notifyError(e, t("Could not save the template")),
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
            <DialogTitle>{template ? t("Edit template") : t("New task template")}</DialogTitle>
            <DialogDescription>{t("Templates describe recurring work for people. They never perform the work.")}</DialogDescription>
          </DialogHeader>
          <FormSection title={t("Task")}>
            <FormField label={t("Title")} htmlFor="tt-title" required>
              <Input id="tt-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={200} required />
            </FormField>
            <FormField label={t("Instructions")} htmlFor="tt-desc" hint={t("Shown on every task this template creates.")}>
              <Textarea id="tt-desc" value={f.description} onChange={(e) => set("description", e.target.value)} rows={3} maxLength={2000} />
            </FormField>
            <FormGrid>
              <FormField label={t("Category")} htmlFor="tt-cat" hint={t("The category decides which queue is checked for waiting work.")}>
                <SelectField id="tt-cat" value={f.category} onValueChange={(v) => set("category", v ?? "other")} options={enumOptions(TASK_CATEGORIES, CATEGORY_LABELS)} disabled={template?.id === "tt_manual"} />
              </FormField>
              <FormField label={t("Priority")} htmlFor="tt-priority">
                <SelectField id="tt-priority" value={f.priority} onValueChange={(v) => set("priority", v ?? "normal")} options={enumOptions(PRIORITIES)} />
              </FormField>
            </FormGrid>
          </FormSection>
          <FormSection title={t("Schedule")}>
            <FormGrid cols={3}>
              <FormField label={t("Runs")} htmlFor="tt-rec">
                <SelectField id="tt-rec" value={f.recurrence} onValueChange={(v) => set("recurrence", v ?? "daily")} options={enumOptions(TASK_RECURRENCES, RECURRENCE_LABELS)} />
              </FormField>
              {f.recurrence === "weekly" && (
                <FormField label={t("Day")} htmlFor="tt-weekday">
                  <SelectField id="tt-weekday" value={f.weekday} onValueChange={(v) => set("weekday", v ?? "1")} options={WEEKDAY_OPTIONS} />
                </FormField>
              )}
              <FormField label={t("Order")} htmlFor="tt-order" hint={t("Lower numbers come first")}>
                <Input id="tt-order" type="number" min={0} max={10000} value={f.sort_order} onChange={(e) => set("sort_order", e.target.value)} />
              </FormField>
            </FormGrid>
            {!isManual && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={f.only_when_pending} onCheckedChange={(v) => set("only_when_pending", v === true)} className="mt-0.5" />
                <span>
                  {t("Only create the task when work is waiting")}
                  <span className="block text-xs text-muted-foreground">{t('For example, skip "Review content" when nothing is in review.')}</span>
                </span>
              </label>
            )}
            {isManual && <Notice tone="policy">{t("Manual posting tasks are created for each approved post scheduled to a human-operated profile, not by the daily run.")}</Notice>}
          </FormSection>
          <FormSection title={t("Assignment")}>
            <FormGrid>
              <FormField label={t("Role")} htmlFor="tt-role" hint={t("Goes to the active person in this role with the fewest open tasks.")}>
                <SelectField
                  id="tt-role"
                  value={f.assignee_role_id}
                  onValueChange={(v) => set("assignee_role_id", v ?? "")}
                  options={(roles.data ?? []).map((r) => ({ value: r.id, label: tServer(r.name) }))}
                  emptyLabel={t("No role")}
                />
              </FormField>
              <FormField label={t("Specific person")} htmlFor="tt-user" hint={t("Overrides the role while this person is active.")}>
                <SelectField
                  id="tt-user"
                  value={f.assignee_user_id}
                  onValueChange={(v) => set("assignee_user_id", v ?? "")}
                  options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name }))}
                  emptyLabel={t("Anyone in the role")}
                />
              </FormField>
              <FormField label={t("Daily target")} htmlFor="tt-target" hint={t("Optional, e.g. 2 drafts a day")}>
                <Input id="tt-target" type="number" min={1} max={100} value={f.target_count} onChange={(e) => set("target_count", e.target.value)} />
              </FormField>
            </FormGrid>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.enabled} onCheckedChange={(v) => set("enabled", v)} /> {t("Enabled")}
            </label>
          </FormSection>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!f.title.trim()}>
              {template ? t("Save template") : t("Create template")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
