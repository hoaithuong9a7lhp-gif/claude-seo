import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { PRIORITIES, TASK_CATEGORIES } from "@shared/constants";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { FormField, FormGrid } from "@/components/data/FormField";
import { enumOptions } from "@/hooks/useListQuery";
import { apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t, tServer } from "@/lib/i18n";
import { useUserOptions } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { CATEGORY_LABELS, type Task } from "./types";

interface TaskForm {
  title: string;
  description: string;
  category: string;
  task_date: string;
  assigned_to: string;
  priority: string;
  link_path: string;
}

export function TaskFormDialog({
  open,
  onOpenChange,
  date,
  canAssignOthers,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  date: string;
  canAssignOthers: boolean;
  onSaved: () => void;
}) {
  const { me } = useAuth();
  const users = useUserOptions();
  const blank = (): TaskForm => ({ title: "", description: "", category: "other", task_date: date, assigned_to: me?.user.id ?? "", priority: "normal", link_path: "" });
  const [f, setF] = useState<TaskForm>(blank);
  const set = <K extends keyof TaskForm>(k: K, v: TaskForm[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (open) setF(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, date]);

  const save = useMutation({
    mutationFn: () =>
      apiPost<Task>("/tasks", {
        title: f.title.trim(),
        description: f.description.trim() || null,
        category: f.category,
        task_date: f.task_date,
        assigned_to: f.assigned_to || null,
        priority: f.priority,
        link_path: f.link_path.trim() || null,
      }),
    onSuccess: () => {
      notifySuccess(t("Task added"));
      onSaved();
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not add the task")),
  });

  const assigneeOptions = canAssignOthers
    ? (users.data ?? []).map((u) => ({ value: u.id, label: u.id === me?.user.id ? t("{name} (me)", { name: u.display_name }) : u.display_name }))
    : [{ value: me?.user.id ?? "", label: t("{name} (me)", { name: me?.user.display_name ?? t("Me") }) }];

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return;
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("Add a task")}</DialogTitle>
            <DialogDescription>{t("One-off work for a person: a shoot to prepare, a supplier to call, a post to check.")}</DialogDescription>
          </DialogHeader>
          <FormField label={t("Title")} htmlFor="task-title" required>
            <Input id="task-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={200} autoFocus required />
          </FormField>
          <FormField label={t("Details")} htmlFor="task-desc">
            <Textarea id="task-desc" value={f.description} onChange={(e) => set("description", e.target.value)} rows={3} maxLength={2000} />
          </FormField>
          <FormGrid>
            <FormField label={t("Category")} htmlFor="task-cat">
              <SelectField id="task-cat" value={f.category} onValueChange={(v) => set("category", v ?? "other")} options={enumOptions(TASK_CATEGORIES, CATEGORY_LABELS)} />
            </FormField>
            <FormField label={t("Date")} htmlFor="task-date">
              <Input id="task-date" type="date" value={f.task_date} onChange={(e) => set("task_date", e.target.value)} required />
            </FormField>
            <FormField label={t("Assignee")} htmlFor="task-assignee" hint={canAssignOthers ? undefined : t("Task managers can assign work to others.")}>
              <SelectField
                id="task-assignee"
                value={f.assigned_to}
                onValueChange={(v) => set("assigned_to", v ?? "")}
                options={assigneeOptions}
                emptyLabel={canAssignOthers ? t("Unassigned") : undefined}
                disabled={!canAssignOthers}
              />
            </FormField>
            <FormField label={t("Priority")} htmlFor="task-priority">
              <SelectField id="task-priority" value={f.priority} onValueChange={(v) => set("priority", v ?? "normal")} options={enumOptions(PRIORITIES)} />
            </FormField>
          </FormGrid>
          <FormField label={t("Link in the hub")} htmlFor="task-link" hint={t("Optional in-app path, for example /customers/local or /content?status=in_review")}>
            <Input id="task-link" value={f.link_path} onChange={(e) => set("link_path", e.target.value)} placeholder="/bookings" maxLength={300} pattern="^/[^/].*" />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!f.title.trim()}>
              {t("Add task")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TaskNotesDialog({
  state,
  onOpenChange,
  onSave,
  saving,
}: {
  state: { task: Task; skip: boolean } | null;
  onOpenChange: (o: boolean) => void;
  onSave: (task: Task, notes: string | null, skip: boolean) => void;
  saving: boolean;
}) {
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (state) setNotes(state.task.notes ?? "");
  }, [state]);
  const skip = state?.skip ?? false;
  return (
    <Dialog open={!!state} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!state) return;
            if (skip && !notes.trim()) return;
            onSave(state.task, notes.trim() || null, skip);
          }}
        >
          <DialogHeader>
            <DialogTitle>{skip ? t("Skip this task") : t("Task note")}</DialogTitle>
            <DialogDescription>{tServer(state?.task.title)}</DialogDescription>
          </DialogHeader>
          <FormField label={skip ? t("Why is it skipped?") : t("Note")} htmlFor="task-notes" required={skip} hint={skip ? t("Your team sees this reason on the plan.") : undefined}>
            <Textarea id="task-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={2000} autoFocus />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={saving} disabled={skip && !notes.trim()}>
              {skip ? t("Skip task") : t("Save note")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
