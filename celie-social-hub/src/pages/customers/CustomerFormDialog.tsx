import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ACQUISITION_SOURCES, CONSENT_CHANNELS, CONSENT_SOURCES, CUSTOMER_LANGUAGES, DATA_SOURCES, LEAD_STATUSES } from "@shared/constants";
import { LANGUAGE_LABELS, humanize, t, tn } from "@/lib/i18n";
import { ChipInput, FormField, FormGrid, FormSection, Notice, StatusBadge } from "@/components/data";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { enumOptions } from "@/hooks/useListQuery";
import { ApiError, apiPatch, isApiError, apiSend } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import {
  ACQUISITION_LABELS,
  CONSENT_CHANNEL_LABELS,
  CONSENT_SOURCE_LABELS,
  DATA_SOURCE_LABELS,
  MATCH_LABELS,
  type CustomerDetail,
  type CustomerRow,
  type CustomerType,
  type DuplicateMatch,
} from "./types";

interface FormState {
  customer_type: CustomerType;
  display_name: string;
  phone: string;
  email: string;
  zalo: string;
  social_handle: string;
  preferred_language: string;
  self_reported_area: string;
  country: string;
  stay_start: string;
  stay_end: string;
  acquisition_source: string;
  acquisition_detail: string;
  styles: string[];
  colors: string[];
  preferred_technician: string;
  tags: string[];
  lead_status: string;
  data_source: string;
  next_follow_up_at: string;
  notes: string;
  marketing_consent: boolean;
  consent_channels: string[];
  consent_source: string;
  consent_evidence: string;
  referral_code_used: string;
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function initialState(type: CustomerType, c?: CustomerDetail | null): FormState {
  const prefs = c?.preferences ?? {};
  return {
    customer_type: c?.customer_type ?? type,
    display_name: c?.display_name ?? "",
    phone: "",
    email: "",
    zalo: "",
    social_handle: c?.social_handle ?? "",
    preferred_language: c?.preferred_language ?? (type === "international" ? "en" : "vi"),
    self_reported_area: c?.self_reported_area ?? "",
    country: c?.country ?? "",
    stay_start: c?.stay_start ?? "",
    stay_end: c?.stay_end ?? "",
    acquisition_source: c?.acquisition_source ?? (type === "international" ? "hotel_partner" : "walk_in"),
    acquisition_detail: c?.acquisition_detail ?? "",
    styles: strList(prefs.styles),
    colors: strList(prefs.colors),
    preferred_technician: typeof prefs.preferred_technician === "string" ? prefs.preferred_technician : "",
    tags: c?.tags ?? [],
    lead_status: c?.lead_status ?? "new",
    data_source: c?.data_source ?? "manual_entry",
    next_follow_up_at: toLocalInput(c?.next_follow_up_at),
    notes: c?.notes ?? "",
    marketing_consent: false,
    consent_channels: [],
    consent_source: "",
    consent_evidence: "",
    referral_code_used: "",
  };
}

const orNull = (s: string) => (s.trim() ? s.trim() : null);

/**
 * Create or edit a customer. Creation records consent explicitly (channels + how it was given);
 * editing never changes consent — that goes through the consent panel so every change is logged.
 */
export function CustomerFormDialog({
  open,
  onOpenChange,
  customerType,
  customer,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerType: CustomerType;
  /** When given, the dialog edits this customer. */
  customer?: CustomerDetail | null;
  onSaved?: (row: CustomerRow) => void;
}) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const editing = !!customer;
  const canPii = can("customers:pii");
  const [f, setF] = useState<FormState>(() => initialState(customerType, customer));
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset when the dialog opens (not when the record refetches while it is open).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setF(initialState(customerType, customer));
      setDuplicates(null);
      setFormError(null);
    }
    wasOpen.current = open;
  }, [open, customerType, customer]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((prev) => ({ ...prev, [key]: value }));
  const intl = f.customer_type === "international";

  const preferences = () => {
    const base: Record<string, unknown> = { ...(customer?.preferences ?? {}) };
    if (f.styles.length) base.styles = f.styles;
    else delete base.styles;
    if (f.colors.length) base.colors = f.colors;
    else delete base.colors;
    if (f.preferred_technician.trim()) base.preferred_technician = f.preferred_technician.trim();
    else delete base.preferred_technician;
    return base;
  };

  const save = useMutation({
    mutationFn: async (allowDuplicate: boolean) => {
      const common = {
        customer_type: f.customer_type,
        display_name: f.display_name.trim(),
        social_handle: orNull(f.social_handle),
        preferred_language: f.preferred_language,
        self_reported_area: orNull(f.self_reported_area),
        country: intl ? orNull(f.country) : null,
        stay_start: intl ? orNull(f.stay_start) : null,
        stay_end: intl ? orNull(f.stay_end) : null,
        acquisition_source: f.acquisition_source,
        acquisition_detail: orNull(f.acquisition_detail),
        preferences: preferences(),
        tags: f.tags,
        lead_status: f.lead_status,
        data_source: f.data_source,
        next_follow_up_at: fromLocalInput(f.next_follow_up_at),
        notes: orNull(f.notes),
      };
      if (editing) {
        const contact: Record<string, string> = {};
        if (canPii) {
          if (f.phone.trim()) contact.phone = f.phone.trim();
          if (f.email.trim()) contact.email = f.email.trim();
          if (f.zalo.trim()) contact.zalo = f.zalo.trim();
        }
        return apiPatch<CustomerRow>(`/customers/${customer!.id}`, { ...common, ...contact });
      }
      const res = await apiSend<CustomerRow, { possible_duplicates: DuplicateMatch[] }>("POST", "/customers", {
        ...common,
        phone: orNull(f.phone),
        email: orNull(f.email),
        zalo: orNull(f.zalo),
        marketing_consent: f.marketing_consent,
        consent_channels: f.marketing_consent ? f.consent_channels : [],
        consent_source: f.marketing_consent ? f.consent_source || undefined : undefined,
        consent_evidence: f.marketing_consent ? orNull(f.consent_evidence) : null,
        referral_code_used: orNull(f.referral_code_used),
        allow_duplicate: allowDuplicate,
      });
      // A 201 can still carry weaker matches (e.g. same name); surface them after saving.
      return Object.assign(res.data, { _similar: res.possible_duplicates ?? [] });
    },
    onSuccess: (row: CustomerRow & { _similar?: DuplicateMatch[] }) => {
      void qc.invalidateQueries({ queryKey: ["/customers"] });
      if (editing) void qc.invalidateQueries({ queryKey: ["customer", customer!.id] });
      const similar = row._similar ?? [];
      notifySuccess(
        editing ? t("Customer updated") : t("Customer added"),
        editing
          ? undefined
          : similar.length
            ? tn(similar.length, "Referral code {code}. Similar existing record: {names}.", "Referral code {code}. Similar existing records: {names}.", {
                code: row.referral_code,
                names: similar
                  .slice(0, 3)
                  .map((d) => d.display_name)
                  .join(", "),
              })
            : t("Referral code {code}", { code: row.referral_code }),
      );
      onOpenChange(false);
      onSaved?.(row);
    },
    onError: (e) => {
      if (isApiError(e, "conflict")) {
        const d = (e as ApiError).details as { possible_duplicates?: DuplicateMatch[] } | undefined;
        setDuplicates(d?.possible_duplicates ?? []);
        setFormError(e.message);
        return;
      }
      if (e instanceof ApiError) {
        const lines = e.detailLines;
        setFormError(lines.length ? `${e.message} — ${lines.join("; ")}` : e.message);
        return;
      }
      notifyError(e, editing ? t("Could not update the customer") : t("Could not add the customer"));
    },
  });

  const consentInvalid = !editing && f.marketing_consent && (!f.consent_channels.length || !f.consent_source);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setDuplicates(null);
    if (consentInvalid) {
      setFormError(t("Marketing consent needs at least one channel and how it was given."));
      return;
    }
    save.mutate(false);
  };

  const toggleChannel = (ch: string, on: boolean) =>
    set("consent_channels", on ? Array.from(new Set([...f.consent_channels, ch])) : f.consent_channels.filter((c) => c !== ch));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit {name}", { name: customer!.display_name }) : intl ? t("New international customer") : t("New local customer")}</DialogTitle>
            <DialogDescription>
              {editing
                ? t("Consent is changed from the consent panel so each change is recorded.")
                : t("Add someone who visited, booked, or asked to hear from the studio. Contact details are encrypted and shown masked.")}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[68vh] space-y-5 overflow-y-auto pr-1 scrollbar-thin">
            <FormSection title={t("Who")}>
              <FormGrid cols={2}>
                <FormField label={t("Display name")} htmlFor="cf-name" required>
                  <Input id="cf-name" value={f.display_name} onChange={(e) => set("display_name", e.target.value)} maxLength={120} required autoFocus />
                </FormField>
                <FormField label={t("Customer type")}>
                  <SelectField
                    value={f.customer_type}
                    onValueChange={(v) => set("customer_type", (v as CustomerType) ?? f.customer_type)}
                    options={[
                      { value: "local", label: t("Local") },
                      { value: "international", label: t("International") },
                    ]}
                    aria-label={t("Customer type")}
                  />
                </FormField>
                <FormField label={t("Preferred language")}>
                  <SelectField
                    value={f.preferred_language}
                    onValueChange={(v) => set("preferred_language", v ?? "vi")}
                    options={enumOptions(CUSTOMER_LANGUAGES, LANGUAGE_LABELS)}
                    aria-label={t("Preferred language")}
                  />
                </FormField>
                <FormField label={t("Social handle")} htmlFor="cf-handle" hint={t("Only a handle the customer shared with you.")}>
                  <Input id="cf-handle" value={f.social_handle} onChange={(e) => set("social_handle", e.target.value)} placeholder={t("@handle")} maxLength={80} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection
              title={t("Contact details")}
              description={
                editing
                  ? canPii
                    ? t("Current values stay as they are unless you type a replacement.")
                    : t("Changing contact details needs the customer contact permission.")
                  : t("Encrypted at rest. Used for exact duplicate checks without storing them in plain text.")
              }
            >
              {editing && !canPii ? (
                <p className="text-[12.5px] text-muted-foreground">
                  {t("Phone {phone} · Email {email} · Zalo {zalo}", {
                    phone: customer!.phone_hint ?? "—",
                    email: customer!.email_hint ?? "—",
                    zalo: customer!.has_zalo ? t("on file") : "—",
                  })}
                </p>
              ) : (
                <FormGrid cols={3}>
                  <FormField label={t("Phone")} htmlFor="cf-phone">
                    <Input
                      id="cf-phone"
                      inputMode="tel"
                      value={f.phone}
                      onChange={(e) => set("phone", e.target.value)}
                      placeholder={editing ? (customer!.phone_hint ?? t("Not on file")) : "+84 90…"}
                      maxLength={40}
                    />
                  </FormField>
                  <FormField label={t("Email")} htmlFor="cf-email">
                    <Input
                      id="cf-email"
                      type="email"
                      value={f.email}
                      onChange={(e) => set("email", e.target.value)}
                      placeholder={editing ? (customer!.email_hint ?? t("Not on file")) : "name@example.com"}
                      maxLength={200}
                    />
                  </FormField>
                  <FormField label={t("Zalo")} htmlFor="cf-zalo">
                    <Input id="cf-zalo" value={f.zalo} onChange={(e) => set("zalo", e.target.value)} placeholder={editing ? (customer!.has_zalo ? t("On file") : t("Not on file")) : t("Zalo number")} maxLength={60} />
                  </FormField>
                </FormGrid>
              )}
            </FormSection>

            <FormSection title={intl ? t("Visit") : t("Area")}>
              <FormGrid cols={intl ? 3 : 2}>
                <FormField label={intl ? t("Staying near") : t("Self-reported area")} htmlFor="cf-area" hint={intl ? t("Hotel or district, if shared.") : t("As the customer described it, e.g. Tân Phú.")}>
                  <Input id="cf-area" value={f.self_reported_area} onChange={(e) => set("self_reported_area", e.target.value)} maxLength={80} />
                </FormField>
                {intl && (
                  <>
                    <FormField label={t("Country")} htmlFor="cf-country" hint={t("2-letter code, e.g. KR, US.")}>
                      <Input id="cf-country" value={f.country} onChange={(e) => set("country", e.target.value.toUpperCase().slice(0, 2))} maxLength={2} className="uppercase" />
                    </FormField>
                    <div />
                    <FormField label={t("Stay from")} htmlFor="cf-stay-start">
                      <Input id="cf-stay-start" type="date" value={f.stay_start} onChange={(e) => set("stay_start", e.target.value)} />
                    </FormField>
                    <FormField label={t("Stay until")} htmlFor="cf-stay-end" error={f.stay_start && f.stay_end && f.stay_end < f.stay_start ? t("Must be on or after the start") : undefined}>
                      <Input id="cf-stay-end" type="date" value={f.stay_end} min={f.stay_start || undefined} onChange={(e) => set("stay_end", e.target.value)} />
                    </FormField>
                  </>
                )}
              </FormGrid>
            </FormSection>

            <FormSection title={t("Source and status")}>
              <FormGrid cols={2}>
                <FormField label={t("How they found us")}>
                  <SelectField value={f.acquisition_source} onValueChange={(v) => set("acquisition_source", v ?? "other")} options={enumOptions(ACQUISITION_SOURCES, ACQUISITION_LABELS)} aria-label={t("Acquisition source")} />
                </FormField>
                <FormField label={t("Source detail")} htmlFor="cf-src-detail" hint={t("e.g. hotel name, event, creator.")}>
                  <Input id="cf-src-detail" value={f.acquisition_detail} onChange={(e) => set("acquisition_detail", e.target.value)} maxLength={200} />
                </FormField>
                <FormField label={t("Lead status")}>
                  <SelectField value={f.lead_status} onValueChange={(v) => set("lead_status", v ?? "new")} options={enumOptions(LEAD_STATUSES)} aria-label={t("Lead status")} />
                </FormField>
                <FormField label={t("Record came from")}>
                  <SelectField value={f.data_source} onValueChange={(v) => set("data_source", v ?? "manual_entry")} options={enumOptions(DATA_SOURCES, DATA_SOURCE_LABELS)} aria-label={t("Data source")} />
                </FormField>
                {!editing && (
                  <FormField label={t("Referral code used")} htmlFor="cf-ref" hint={t("Code from the friend who referred them, if any.")}>
                    <Input id="cf-ref" value={f.referral_code_used} onChange={(e) => set("referral_code_used", e.target.value.toUpperCase())} maxLength={20} className="font-mono uppercase" />
                  </FormField>
                )}
                <FormField label={t("Next follow-up")} htmlFor="cf-follow" hint={!editing && f.marketing_consent ? t("Leave empty to use the CRM default.") : t("Studio time (Asia/Ho_Chi_Minh).")}>
                  <Input id="cf-follow" type="datetime-local" value={f.next_follow_up_at} onChange={(e) => set("next_follow_up_at", e.target.value)} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title={t("Preferences")}>
              <FormGrid cols={2}>
                <FormField label={t("Favourite styles")}>
                  <ChipInput value={f.styles} onChange={(v) => set("styles", v)} placeholder={t("e.g. chrome, french tip")} max={20} />
                </FormField>
                <FormField label={t("Favourite colours")}>
                  <ChipInput value={f.colors} onChange={(v) => set("colors", v)} placeholder={t("e.g. cherry, nude")} max={20} />
                </FormField>
                <FormField label={t("Preferred technician")} htmlFor="cf-tech">
                  <Input id="cf-tech" value={f.preferred_technician} onChange={(e) => set("preferred_technician", e.target.value)} maxLength={80} />
                </FormField>
                <FormField label={t("Tags")}>
                  <ChipInput value={f.tags} onChange={(v) => set("tags", v)} placeholder={t("Add tag")} max={20} />
                </FormField>
              </FormGrid>
              <FormField label={t("Private notes")} htmlFor="cf-notes" hint={t("Encrypted. Avoid health details unless the customer asked you to note them.")} className="mt-3">
                <Textarea id="cf-notes" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={5000} />
              </FormField>
            </FormSection>

            {!editing && (
              <FormSection title={t("Marketing consent")} description={t("Only record consent the customer actually gave. Without it, contact is limited to service messages.")}>
                <label className="flex items-center gap-2 text-[13px]">
                  <Switch checked={f.marketing_consent} onCheckedChange={(v) => set("marketing_consent", v)} aria-label={t("Customer agreed to marketing contact")} />
                  {t("The customer agreed to hear from the studio about offers and news")}
                </label>
                {f.marketing_consent && (
                  <div className="mt-3 space-y-3 rounded-md border border-border bg-cream/40 p-3">
                    <FormField label={t("Consented channels")} required error={!f.consent_channels.length ? t("Select at least one channel") : undefined}>
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {CONSENT_CHANNELS.map((ch) => (
                          <label key={ch} className="flex items-center gap-1.5 text-[13px]">
                            <Checkbox checked={f.consent_channels.includes(ch)} onCheckedChange={(v) => toggleChannel(ch, v === true)} />
                            {CONSENT_CHANNEL_LABELS[ch]}
                          </label>
                        ))}
                      </div>
                    </FormField>
                    <FormGrid cols={2}>
                      <FormField label={t("How consent was given")} required error={!f.consent_source ? t("Required") : undefined}>
                        <SelectField
                          value={f.consent_source}
                          onValueChange={(v) => set("consent_source", v ?? "")}
                          options={enumOptions(CONSENT_SOURCES, CONSENT_SOURCE_LABELS)}
                          placeholder={t("Choose…")}
                          aria-label={t("Consent source")}
                        />
                      </FormField>
                      <FormField label={t("Evidence")} htmlFor="cf-evidence" hint={t("e.g. signed card #, form ID, message date.")}>
                        <Input id="cf-evidence" value={f.consent_evidence} onChange={(e) => set("consent_evidence", e.target.value)} maxLength={500} />
                      </FormField>
                    </FormGrid>
                  </div>
                )}
              </FormSection>
            )}

            {formError && (
              <Notice tone={duplicates?.length ? "warning" : "danger"} title={duplicates?.length ? t("Possible duplicate") : undefined}>
                {formError}
              </Notice>
            )}
            {duplicates && duplicates.length > 0 && <DuplicateList items={duplicates} />}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            {duplicates && duplicates.length > 0 && !editing && (
              <Button type="button" variant="outline" onClick={() => save.mutate(true)} loading={save.isPending && save.variables === true}>
                {t("Create anyway")}
              </Button>
            )}
            <Button type="submit" loading={save.isPending && save.variables === false} disabled={!f.display_name.trim()}>
              {editing ? t("Save changes") : t("Add customer")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DuplicateList({ items, className, action }: { items: DuplicateMatch[]; className?: string; action?: (d: DuplicateMatch) => ReactNode }) {
  return (
    <ul className={cn("divide-y divide-border rounded-md border border-border bg-surface", className)}>
      {items.map((d) => (
        <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
          <div className="min-w-0 flex-1">
            <Link to={`/customers/${d.id}`} className="font-medium text-foreground hover:text-cherry hover:underline" target="_blank" rel="noreferrer">
              {d.display_name}
            </Link>
            <div className="text-[11.5px] text-muted-foreground">
              {humanize(d.customer_type)} · {[d.phone_hint, d.email_hint].filter(Boolean).join(" · ") || t("no contact on file")}
            </div>
          </div>
          <span className="text-[11.5px] text-muted-foreground">{t("Matched on {fields}", { fields: d.matched_on.map((m) => MATCH_LABELS[m] ?? m).join(", ") })}</span>
          <StatusBadge status={d.lead_status} />
          {action?.(d)}
        </li>
      ))}
    </ul>
  );
}
