import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CREATOR_PLATFORMS, CUSTOMER_LANGUAGES } from "@shared/constants";
import { LANGUAGE_LABELS, t } from "@/lib/i18n";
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
import { notifyError, notifySuccess } from "@/lib/notify";
import { CheckGroup } from "../campaigns/fields";
import { PLATFORM_NAMES, type Creator } from "./types";

interface FormState {
  display_name: string;
  primary_platform: string;
  handle: string;
  profile_url: string;
  follower_count: string;
  follower_count_source: "self_reported" | "manual_check";
  audience_area: string;
  languages: string[];
  niches: string[];
  contact: string;
  payout_details: string;
  application_notes: string;
  disclosure_agreed: boolean;
}

function initialState(c?: Creator | null): FormState {
  return {
    display_name: c?.display_name ?? "",
    primary_platform: c?.primary_platform ?? "instagram",
    handle: c?.handle ?? "",
    profile_url: c?.profile_url ?? "",
    follower_count: c?.follower_count !== null && c?.follower_count !== undefined ? String(c.follower_count) : "",
    follower_count_source: c?.follower_count_source === "manual_check" ? "manual_check" : "self_reported",
    audience_area: c?.audience_area ?? "",
    languages: c?.languages ?? ["vi"],
    niches: c?.niches ?? [],
    contact: "",
    payout_details: "",
    application_notes: c?.application_notes ?? "",
    disclosure_agreed: c?.disclosure_agreed ?? false,
  };
}

const SOURCE_OPTIONS = [
  { value: "self_reported", label: t("Self-reported by the creator") },
  { value: "manual_check", label: t("Checked by hand on the public profile") },
];

export const DISCLOSURE_AGREEMENT = t(
  "I will clearly label every post about Celie Nail Studio as sponsored (for example #ad / #quảngcáo, or the platform's paid-partnership label). I am never asked for a review or rating.",
);

export function CreatorFormDialog({ open, onOpenChange, creator }: { open: boolean; onOpenChange: (o: boolean) => void; creator?: Creator | null }) {
  const qc = useQueryClient();
  const editing = !!creator;
  const [f, setF] = useState<FormState>(() => initialState(creator));
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const approved = editing && ["approved", "active"].includes(creator!.status);

  useEffect(() => {
    if (open) setF(initialState(creator));
  }, [open, creator]);

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        display_name: f.display_name.trim(),
        primary_platform: f.primary_platform,
        handle: f.handle.trim().replace(/^@/, ""),
        profile_url: f.profile_url.trim() || null,
        follower_count: f.follower_count.trim() ? Number(f.follower_count) : null,
        follower_count_source: f.follower_count_source,
        audience_area: f.audience_area.trim() || null,
        languages: f.languages,
        niches: f.niches,
        application_notes: f.application_notes.trim() || null,
        disclosure_agreed: f.disclosure_agreed,
      };
      // Contact and payout details are write-only: only send them when typed.
      if (!editing || f.contact.trim()) body.contact = f.contact.trim() || null;
      if (!editing || f.payout_details.trim()) body.payout_details = f.payout_details.trim() || null;
      return editing ? apiPatch<Creator>(`/creators/${creator!.id}`, body) : apiPost<Creator>("/creators", body);
    },
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ["/creators"] });
      void qc.invalidateQueries({ queryKey: ["creator", c.id] });
      notifySuccess(editing ? t("Creator updated") : t("Creator added"), editing ? undefined : t("The application is waiting for review."));
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not save the creator")),
  });

  const followersInvalid = !!f.follower_count.trim() && !/^\d+$/.test(f.follower_count.trim());
  const canSubmit = !!f.display_name.trim() && !!f.handle.trim() && !followersInvalid && !(approved && !f.disclosure_agreed);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (canSubmit) save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit {name}", { name: creator!.display_name }) : t("Add a creator")}</DialogTitle>
            <DialogDescription>{t("Real local creators who applied or agreed to be contacted. Every application is reviewed by a person.")}</DialogDescription>
          </DialogHeader>

          <div className="-mx-5 max-h-[64vh] space-y-6 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin">
            <FormSection title={t("Profile")}>
              <FormGrid>
                <FormField label={t("Display name")} htmlFor="cr-name" required>
                  <Input id="cr-name" value={f.display_name} onChange={(e) => set("display_name", e.target.value)} maxLength={120} required />
                </FormField>
                <FormField label={t("Primary platform")} htmlFor="cr-platform" required>
                  <SelectField id="cr-platform" value={f.primary_platform} onValueChange={(v) => set("primary_platform", v ?? "instagram")} options={enumOptions(CREATOR_PLATFORMS, PLATFORM_NAMES)} />
                </FormField>
                <FormField label={t("Handle")} htmlFor="cr-handle" required>
                  <Input id="cr-handle" value={f.handle} onChange={(e) => set("handle", e.target.value)} maxLength={80} placeholder="@" required />
                </FormField>
                <FormField label={t("Profile URL")} htmlFor="cr-url">
                  <Input id="cr-url" type="url" value={f.profile_url} onChange={(e) => set("profile_url", e.target.value)} placeholder="https://" />
                </FormField>
                <FormField label={t("Followers")} htmlFor="cr-followers" error={followersInvalid ? t("Whole number only.") : null}>
                  <Input id="cr-followers" inputMode="numeric" className="num" value={f.follower_count} onChange={(e) => set("follower_count", e.target.value.replace(/[\s,.]/g, ""))} />
                </FormField>
                <FormField label={t("Follower count source")} htmlFor="cr-source">
                  <SelectField
                    id="cr-source"
                    value={f.follower_count_source}
                    onValueChange={(v) => set("follower_count_source", v === "manual_check" ? "manual_check" : "self_reported")}
                    options={SOURCE_OPTIONS}
                  />
                </FormField>
              </FormGrid>
              <p className="text-xs text-muted-foreground">
                {t("Follower counts are self-reported or checked by a person on the public profile. The hub never scrapes profiles or follower lists.")}
              </p>
            </FormSection>

            <FormSection title={t("Audience")}>
              <FormGrid>
                <FormField label={t("Audience area")} htmlFor="cr-area" hint={t("e.g. Tân Phú, District 7, Korean community")}>
                  <Input id="cr-area" value={f.audience_area} onChange={(e) => set("audience_area", e.target.value)} maxLength={120} />
                </FormField>
                <FormField label={t("Niches")} htmlFor="cr-niches">
                  <ChipInput id="cr-niches" value={f.niches} onChange={(v) => set("niches", v)} placeholder={t("nails, beauty, lifestyle…")} max={10} />
                </FormField>
                <FormField label={t("Languages")} className="sm:col-span-2">
                  <CheckGroup options={enumOptions(CUSTOMER_LANGUAGES, LANGUAGE_LABELS)} value={f.languages} onChange={(v) => set("languages", v)} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title={t("Private details")} description={t("Encrypted at rest. Revealing them later is logged with a reason.")}>
              <FormGrid>
                <FormField
                  label={t("Contact")}
                  htmlFor="cr-contact"
                  hint={
                    editing
                      ? creator!.has_contact
                        ? t("On file ({hint}). Leave empty to keep.", { hint: creator!.contact_hint ?? t("hidden") })
                        : t("None on file.")
                      : t("Phone, email or Zalo the creator gave you.")
                  }
                >
                  <Input id="cr-contact" value={f.contact} onChange={(e) => set("contact", e.target.value)} maxLength={200} autoComplete="off" />
                </FormField>
                <FormField
                  label={t("Payout details")}
                  htmlFor="cr-payout"
                  hint={editing ? (creator!.has_payout_details ? t("On file. Leave empty to keep.") : t("None on file.")) : t("Only if a paid collaboration is agreed.")}
                >
                  <Input id="cr-payout" value={f.payout_details} onChange={(e) => set("payout_details", e.target.value)} maxLength={500} autoComplete="off" />
                </FormField>
                <FormField label={t("Application notes")} htmlFor="cr-notes" className="sm:col-span-2">
                  <Textarea id="cr-notes" rows={3} value={f.application_notes} onChange={(e) => set("application_notes", e.target.value)} maxLength={2000} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title={t("Sponsorship disclosure")}>
              <label className="flex items-start gap-2.5 rounded-md border border-border px-3 py-2.5 text-sm">
                <Checkbox checked={f.disclosure_agreed} onCheckedChange={(v) => set("disclosure_agreed", !!v)} className="mt-0.5" />
                <span>
                  <span className="font-medium">{t("The creator agreed to clear sponsorship disclosure")}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">“{DISCLOSURE_AGREEMENT}”</span>
                </span>
              </label>
              {!f.disclosure_agreed && (
                <Notice tone={approved ? "danger" : "info"}>
                  {approved
                    ? t("Approved creators must keep the disclosure agreement. Pause or end the creator instead.")
                    : t("Creators cannot be approved or given collaborations until they agree to disclose sponsorship.")}
                </Notice>
              )}
            </FormSection>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!canSubmit}>
              {editing ? t("Save changes") : t("Add creator")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
