import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCOUNT_TYPES, CONTENT_LANGUAGES, PLATFORMS, PROFILE_STATUSES } from "@shared/constants";
import { LANGUAGE_LABELS, PLATFORM_LABELS, t } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField, FormGrid, FormSection } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { ChipInput } from "@/components/data/ChipInput";
import { enumOptions } from "@/hooks/useListQuery";
import { apiPatch, apiPost } from "@/lib/api";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { useUserOptions } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { isHumanOnly } from "@/components/social/PlatformMark";
import { WEEKDAYS, type SocialProfile } from "./types";

interface FormState {
  platform: string;
  display_name: string;
  account_owner: string;
  owner_authorization_at: string;
  profile_url: string;
  account_type: string;
  preferred_language: string;
  target_community: string;
  assigned_operator_id: string;
  days: number[];
  times: string[];
  posts_per_week: string;
  internal_notes: string;
  status: string;
}

function initialState(p?: SocialProfile | null): FormState {
  return {
    platform: p?.platform ?? "facebook_page",
    display_name: p?.display_name ?? "",
    account_owner: p?.account_owner ?? "",
    owner_authorization_at: toLocalInput(p?.owner_authorization_at),
    profile_url: p?.profile_url ?? "",
    account_type: p?.account_type ?? "business",
    preferred_language: p?.preferred_language ?? "vi",
    target_community: p?.target_community ?? "",
    assigned_operator_id: p?.assigned_operator_id ?? "",
    days: p?.content_schedule?.days ?? [],
    times: p?.content_schedule?.times ?? [],
    posts_per_week: p?.content_schedule?.posts_per_week ? String(p.content_schedule.posts_per_week) : "",
    internal_notes: p?.internal_notes ?? "",
    status: p?.status ?? "active",
  };
}

function normalizeTime(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})[:.h]?(\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function ProfileFormDialog({ open, onOpenChange, profile }: { open: boolean; onOpenChange: (o: boolean) => void; profile?: SocialProfile | null }) {
  const qc = useQueryClient();
  const users = useUserOptions();
  const [f, setF] = useState<FormState>(() => initialState(profile));
  const editing = !!profile;
  const personal = isHumanOnly(f.platform);

  useEffect(() => {
    if (open) setF(initialState(profile));
  }, [open, profile]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((prev) => ({ ...prev, [k]: v }));

  function onPlatformChange(v: string | undefined) {
    const platform = v ?? "facebook_page";
    setF((prev) => ({
      ...prev,
      platform,
      account_type: isHumanOnly(platform) ? "personal" : platform === "facebook_page" && prev.account_type === "personal" ? "business" : prev.account_type,
    }));
  }

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        platform: f.platform,
        display_name: f.display_name.trim(),
        account_owner: f.account_owner.trim(),
        owner_authorization_at: f.owner_authorization_at ? fromLocalInput(f.owner_authorization_at) : null,
        profile_url: f.profile_url.trim() || null,
        account_type: f.account_type,
        preferred_language: f.preferred_language,
        target_community: f.target_community.trim() || null,
        assigned_operator_id: f.assigned_operator_id || null,
        content_schedule:
          f.days.length || f.times.length || f.posts_per_week ? { days: f.days, times: f.times, posts_per_week: Number(f.posts_per_week || 0) } : null,
        internal_notes: f.internal_notes.trim() || null,
        status: f.status,
      };
      return editing ? apiPatch<SocialProfile>(`/social-profiles/${profile!.id}`, body) : apiPost<SocialProfile>("/social-profiles", body);
    },
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ["/social-profiles"] });
      qc.setQueryData(["social-profile", p.id], p);
      notifySuccess(
        editing ? t("Profile updated") : t("Profile added"),
        isHumanOnly(p.platform) ? t("Personal profiles stay human-operated: posting tasks are created for a person.") : undefined,
      );
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not save the profile")),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const accountTypeOptions = enumOptions(ACCOUNT_TYPES).filter((o) => (personal ? o.value === "personal" : f.platform === "facebook_page" ? o.value !== "personal" : true));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit {name}", { name: profile!.display_name }) : t("Add a social profile")}</DialogTitle>
            <DialogDescription>
              {t("Record the profile and who owns it. Passwords and session cookies are never stored — business accounts connect through official Facebook Login.")}
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-5 max-h-[62vh] space-y-6 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin">
            <FormSection title={t("Profile")}>
              <FormGrid>
                <FormField label={t("Platform")} htmlFor="pf-platform" required>
                  <SelectField id="pf-platform" value={f.platform} onValueChange={onPlatformChange} options={enumOptions(PLATFORMS, PLATFORM_LABELS)} />
                </FormField>
                <FormField label={t("Account type")} htmlFor="pf-type" required>
                  <SelectField id="pf-type" value={f.account_type} onValueChange={(v) => set("account_type", v ?? "business")} options={accountTypeOptions} disabled={personal} />
                </FormField>
                <FormField label={t("Display name")} htmlFor="pf-name" required>
                  <Input id="pf-name" value={f.display_name} onChange={(e) => set("display_name", e.target.value)} maxLength={120} required />
                </FormField>
                <FormField label={t("Profile URL")} htmlFor="pf-url" hint={t("https:// link to the public profile")}>
                  <Input id="pf-url" type="url" value={f.profile_url} onChange={(e) => set("profile_url", e.target.value)} placeholder="https://" />
                </FormField>
                <FormField label={t("Account owner")} htmlFor="pf-owner" required hint={t("The real person or business that owns the account")}>
                  <Input id="pf-owner" value={f.account_owner} onChange={(e) => set("account_owner", e.target.value)} maxLength={120} required />
                </FormField>
                <FormField
                  label={t("Owner authorization")}
                  htmlFor="pf-auth"
                  required={personal}
                  hint={personal ? t("When the owner agreed the studio may coordinate this personal profile") : t("Optional for business accounts")}
                >
                  <Input id="pf-auth" type="datetime-local" value={f.owner_authorization_at} onChange={(e) => set("owner_authorization_at", e.target.value)} />
                </FormField>
              </FormGrid>
              {personal && (
                <Notice tone="policy" className="mt-3" title={t("Human-operated only")}>
                  {t(
                    "Personal Facebook and Instagram profiles are never automated: no API posting, no automated friend requests or messages. The hub only creates manual posting tasks for the owner or an authorized operator.",
                  )}
                </Notice>
              )}
            </FormSection>

            <FormSection title={t("Audience & ownership")}>
              <FormGrid>
                <FormField label={t("Preferred language")} htmlFor="pf-lang">
                  <SelectField id="pf-lang" value={f.preferred_language} onValueChange={(v) => set("preferred_language", v ?? "vi")} options={enumOptions(CONTENT_LANGUAGES, LANGUAGE_LABELS)} />
                </FormField>
                <FormField label={t("Assigned operator")} htmlFor="pf-op">
                  <SelectField
                    id="pf-op"
                    value={f.assigned_operator_id}
                    onValueChange={(v) => set("assigned_operator_id", v ?? "")}
                    emptyLabel={t("Unassigned")}
                    options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name }))}
                  />
                </FormField>
                <FormField label={t("Target community")} htmlFor="pf-comm" className="sm:col-span-2" hint={t("e.g. Tan Phu office workers, Korean expats in District 7")}>
                  <Input id="pf-comm" value={f.target_community} onChange={(e) => set("target_community", e.target.value)} maxLength={200} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title={t("Posting rhythm")} description={t("Used to plan the calendar and daily tasks. Nothing posts automatically without approval.")}>
              <div className="space-y-3">
                <div className="flex flex-wrap gap-3">
                  {WEEKDAYS.map((d) => (
                    <label key={d.value} className="flex items-center gap-1.5 text-sm">
                      <Checkbox
                        checked={f.days.includes(d.value)}
                        onCheckedChange={(c) => set("days", c ? [...f.days, d.value].sort() : f.days.filter((x) => x !== d.value))}
                      />
                      {d.short}
                    </label>
                  ))}
                </div>
                <FormGrid>
                  <FormField label={t("Times (HH:MM)")} htmlFor="pf-times">
                    <ChipInput id="pf-times" value={f.times} onChange={(v) => set("times", v)} normalize={normalizeTime} placeholder="11:30, 19:00" max={10} />
                  </FormField>
                  <FormField label={t("Posts per week")} htmlFor="pf-ppw">
                    <Input id="pf-ppw" type="number" min={0} max={50} value={f.posts_per_week} onChange={(e) => set("posts_per_week", e.target.value)} />
                  </FormField>
                </FormGrid>
              </div>
            </FormSection>

            <FormSection title={t("Internal")}>
              <FormGrid>
                <FormField label={t("Status")} htmlFor="pf-status">
                  <SelectField id="pf-status" value={f.status} onValueChange={(v) => set("status", v ?? "active")} options={enumOptions(PROFILE_STATUSES)} />
                </FormField>
                <div />
                <FormField label={t("Internal notes")} htmlFor="pf-notes" className="sm:col-span-2" hint={t("Visible to staff only")}>
                  <Textarea id="pf-notes" rows={3} value={f.internal_notes} onChange={(e) => set("internal_notes", e.target.value)} maxLength={4000} />
                </FormField>
              </FormGrid>
            </FormSection>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!f.display_name.trim() || !f.account_owner.trim() || (personal && !f.owner_authorization_at)}>
              {editing ? t("Save changes") : t("Add profile")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

