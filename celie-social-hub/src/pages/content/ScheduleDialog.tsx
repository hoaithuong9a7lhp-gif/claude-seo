import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Hand, Radio } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { FormField } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { PlatformMark, isHumanOnly, platformLabel } from "@/components/social/PlatformMark";
import { apiList, apiPost } from "@/lib/api";
import { addDaysToDate, fromLocalInput, toLocalInput, todayStudio } from "@/lib/dates";
import { t, tn } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import type { SocialProfile } from "../social-profiles/types";
import type { ContentDetail } from "./types";

export function ScheduleDialog({
  open,
  onOpenChange,
  content,
  onScheduled,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  content: ContentDetail;
  onScheduled: () => void;
}) {
  const [when, setWhen] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const profiles = useQuery({
    queryKey: ["/social-profiles", { status: "active", page_size: "100", purpose: "schedule" }],
    queryFn: () => apiList<SocialProfile>("/social-profiles", { status: "active", page_size: 100 }),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setWhen(content.scheduled_at ? toLocalInput(content.scheduled_at) : `${addDaysToDate(todayStudio(), 1)}T11:00`);
    setSelected(content.target_profile_ids ?? []);
  }, [open, content.scheduled_at, content.target_profile_ids]);

  const rows = profiles.data?.data ?? [];
  const chosen = useMemo(() => rows.filter((p) => selected.includes(p.id)), [rows, selected]);
  const manual = chosen.filter((p) => p.connection_status !== "connected");
  const api = chosen.filter((p) => p.connection_status === "connected");
  const igNeedsMedia = api.some((p) => p.platform === "instagram_business") && content.media.length === 0;
  const iso = fromLocalInput(when);
  const inPast = !!iso && Date.parse(iso) < Date.now() + 60_000;

  const schedule = useMutation({
    mutationFn: () =>
      apiPost<{ manual_tasks_created: number; api_profiles: number }>(`/content/${content.id}/schedule`, { scheduled_at: iso, profile_ids: selected }),
    onSuccess: (r) => {
      const parts = [];
      if (r.api_profiles) parts.push(tn(r.api_profiles, "{n} profile will publish through the Meta API", "{n} profiles will publish through the Meta API"));
      if (r.manual_tasks_created) parts.push(tn(r.manual_tasks_created, "{n} manual posting task created", "{n} manual posting tasks created"));
      notifySuccess(t("Content scheduled"), parts.join(" · "));
      onScheduled();
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not schedule")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("Schedule “{title}”", { title: content.title })}</DialogTitle>
          <DialogDescription>
            {t("Times are studio time (Asia/Ho Chi Minh). Connected business accounts publish the approved text exactly; every other profile gets a manual posting task.")}
          </DialogDescription>
        </DialogHeader>

        <FormField label={t("Publish at")} htmlFor="sch-when" required error={inPast ? t("Choose a time at least one minute from now.") : null}>
          <Input id="sch-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="max-w-60" />
        </FormField>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-[13px] font-medium">{t("Profiles")}</span>
            <span className="text-xs text-muted-foreground">{t("{n} selected", { n: selected.length })}</span>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-md border border-border scrollbar-thin">
            {profiles.isLoading ? (
              <div className="space-y-2 p-3">
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
              </div>
            ) : rows.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{t("No active social profiles. Add one in Social profiles first.")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((p) => {
                  const on = selected.includes(p.id);
                  const viaApi = p.connection_status === "connected";
                  return (
                    <li key={p.id}>
                      <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent/50", on && "bg-accent/40")}>
                        <Checkbox checked={on} onCheckedChange={(c) => setSelected((s) => (c ? [...s, p.id] : s.filter((x) => x !== p.id)))} />
                        <PlatformMark platform={p.platform} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{p.display_name}</span>
                          <span className="block truncate text-[11.5px] text-muted-foreground">{platformLabel(p.platform)}</span>
                        </span>
                        {viaApi ? (
                          <span className="inline-flex items-center gap-1 text-[11.5px] text-success">
                            <Radio className="size-3" /> Meta API
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                            <Hand className="size-3" /> {isHumanOnly(p.platform) ? t("Human-operated") : t("Manual")}
                          </span>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {manual.length > 0 && (
          <Notice tone="info" title={tn(manual.length, "{n} manual posting task will be created", "{n} manual posting tasks will be created")}>
            <ul className="space-y-0.5">
              {manual.map((p) => (
                <li key={p.id}>
                  {p.display_name} → {p.assigned_operator_name ?? t("unassigned (assign an operator on the profile)")}
                  {isHumanOnly(p.platform) ? ` · ${t("personal profile, posted by hand")}` : ""}
                </li>
              ))}
            </ul>
            <p className="mt-1">{t("The task appears in Daily tasks on the publish date, with the approved caption to copy exactly.")}</p>
          </Notice>
        )}
        {igNeedsMedia && (
          <Notice tone="warning" title={t("Instagram needs media")}>
            {t("Attach at least one image or video before scheduling to a connected Instagram account.")}
          </Notice>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button onClick={() => schedule.mutate()} loading={schedule.isPending} disabled={!iso || inPast || selected.length === 0 || igNeedsMedia}>
            {t("Schedule post")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
