import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FormField, FormGrid } from "@/components/data/FormField";
import { ChipInput, normalizeHashtag } from "@/components/data/ChipInput";
import { Notice } from "@/components/data/Notice";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiPut } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

export interface AllSettings {
  brand_voice: {
    persona: string;
    tone: string;
    keywords: string[];
    avoid_words: string[];
    emoji_policy: "none" | "light" | "expressive";
    default_hashtags: string[];
    signature: { vi: string; en: string; zh: string };
    max_caption_length: number;
  };
  approval: {
    require_distinct_approver: boolean;
    require_disclosure_for_campaign_content: boolean;
    duplicate_warn_threshold: number;
    duplicate_block_threshold: number;
  };
  business: {
    studio_name: string;
    address: string;
    district: string;
    city: string;
    public_phone: string;
    opening_hours: string;
    booking_url: string;
    instagram_handle: string;
    facebook_url: string;
  };
  tasks: { generate_daily: boolean; verification_due_soon_hours: number; follow_up_batch_limit: number };
  crm: { default_follow_up_days: number; require_consent_evidence: boolean };
}

export const SETTINGS_KEY = ["/settings"] as const;

/** Local editable copy of one settings group, saved with PUT /settings/:key. */
function useSettingDraft<K extends keyof AllSettings>(key: K, value: AllSettings[K]) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<AllSettings[K]>(value);
  useEffect(() => setDraft(value), [value]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  const save = useMutation({
    mutationFn: () => apiPut<AllSettings[K]>(`/settings/${key}`, draft),
    onSuccess: (saved) => {
      qc.setQueryData<AllSettings>(SETTINGS_KEY, (prev) => (prev ? { ...prev, [key]: saved } : prev));
      notifySuccess("Settings saved");
    },
    onError: (e) => notifyError(e, "Could not save settings"),
  });
  const set = <F extends keyof AllSettings[K]>(field: F, v: AllSettings[K][F]) => setDraft((d) => ({ ...d, [field]: v }));
  return { draft, set, setDraft, dirty, save, reset: () => setDraft(value) };
}

function SettingsCard({
  title,
  description,
  children,
  dirty,
  saving,
  readOnly,
  onSave,
  onReset,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  dirty: boolean;
  saving: boolean;
  readOnly: boolean;
  onSave: () => void;
  onReset: () => void;
}) {
  return (
    <Card>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSave();
        }}
      >
        <div className="border-b border-border px-5 py-4">
          <h2 className="display text-lg">{title}</h2>
          {description && <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{description}</p>}
        </div>
        <CardContent className="space-y-4 py-5">
          <fieldset disabled={readOnly} className="space-y-4">
            {children}
          </fieldset>
        </CardContent>
        {!readOnly && (
          <div className="flex items-center justify-end gap-2 border-t border-border bg-cream/40 px-5 py-3">
            {dirty && <span className="mr-auto text-xs text-warning">Unsaved changes</span>}
            <Button type="button" variant="ghost" disabled={!dirty || saving} onClick={onReset}>
              Discard
            </Button>
            <Button type="submit" loading={saving} disabled={!dirty}>
              Save
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function ToggleRow({ label, hint, checked, onChange }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-md border border-border px-3 py-2.5">
      <span className="text-sm">
        {label}
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

const num = (v: string, fallback: number) => (v === "" || Number.isNaN(Number(v)) ? fallback : Number(v));

export function BusinessForm({ value, readOnly }: { value: AllSettings["business"]; readOnly: boolean }) {
  const s = useSettingDraft("business", value);
  const d = s.draft;
  const text = (field: keyof AllSettings["business"], label: string, opts: { hint?: string; max?: number; placeholder?: string } = {}) => (
    <FormField label={label} htmlFor={`biz-${field}`} hint={opts.hint}>
      <Input id={`biz-${field}`} value={d[field]} onChange={(e) => s.set(field, e.target.value)} maxLength={opts.max ?? 300} placeholder={opts.placeholder} />
    </FormField>
  );
  return (
    <SettingsCard
      title="Studio profile"
      description="Public details used in caption signatures, booking replies and reports."
      dirty={s.dirty}
      saving={s.save.isPending}
      readOnly={readOnly}
      onSave={() => s.save.mutate()}
      onReset={s.reset}
    >
      <FormGrid>
        {text("studio_name", "Studio name", { max: 120 })}
        {text("public_phone", "Public phone", { max: 40, placeholder: "+84 …" })}
        {text("address", "Street address")}
        {text("district", "District", { max: 80 })}
        {text("city", "City", { max: 80 })}
        {text("opening_hours", "Opening hours", { max: 200, placeholder: "Tue–Sun 09:00–20:00" })}
        {text("booking_url", "Booking link", { placeholder: "https://" })}
        {text("instagram_handle", "Instagram handle", { max: 60, placeholder: "@celienailstudio" })}
        {text("facebook_url", "Facebook Page URL", { placeholder: "https://facebook.com/…" })}
      </FormGrid>
    </SettingsCard>
  );
}

export function BrandVoiceForm({ value, readOnly }: { value: AllSettings["brand_voice"]; readOnly: boolean }) {
  const s = useSettingDraft("brand_voice", value);
  const d = s.draft;
  return (
    <SettingsCard
      title="Brand voice"
      description="Used by the Content AI Studio for template and AI drafts, and checked when captions are reviewed. Drafts always need human approval."
      dirty={s.dirty}
      saving={s.save.isPending}
      readOnly={readOnly}
      onSave={() => s.save.mutate()}
      onReset={s.reset}
    >
      <FormField label="Persona" htmlFor="bv-persona" hint="Who is speaking, in two or three sentences.">
        <Textarea id="bv-persona" value={d.persona} onChange={(e) => s.set("persona", e.target.value)} rows={3} maxLength={1000} />
      </FormField>
      <FormGrid>
        <FormField label="Tone" htmlFor="bv-tone">
          <Input id="bv-tone" value={d.tone} onChange={(e) => s.set("tone", e.target.value)} maxLength={300} />
        </FormField>
        <FormField label="Emoji use" htmlFor="bv-emoji">
          <SelectField
            id="bv-emoji"
            value={d.emoji_policy}
            onValueChange={(v) => v && s.set("emoji_policy", v as AllSettings["brand_voice"]["emoji_policy"])}
            options={[
              { value: "none", label: "None" },
              { value: "light", label: "Light (one or two)" },
              { value: "expressive", label: "Expressive" },
            ]}
            disabled={readOnly}
          />
        </FormField>
        <FormField label="Words we use" htmlFor="bv-keywords">
          <ChipInput id="bv-keywords" value={d.keywords} onChange={(v) => s.set("keywords", v)} max={40} disabled={readOnly} />
        </FormField>
        <FormField label="Words we avoid" htmlFor="bv-avoid" hint="Flagged in review, e.g. exaggerated claims.">
          <ChipInput id="bv-avoid" value={d.avoid_words} onChange={(v) => s.set("avoid_words", v)} max={40} disabled={readOnly} />
        </FormField>
        <FormField label="Default hashtags" htmlFor="bv-hashtags">
          <ChipInput id="bv-hashtags" value={d.default_hashtags} onChange={(v) => s.set("default_hashtags", v)} normalize={normalizeHashtag} max={15} disabled={readOnly} />
        </FormField>
        <FormField label="Maximum caption length" htmlFor="bv-max" hint="Instagram allows 2,200 characters.">
          <Input id="bv-max" type="number" min={100} max={2200} value={d.max_caption_length} onChange={(e) => s.set("max_caption_length", num(e.target.value, d.max_caption_length))} />
        </FormField>
      </FormGrid>
      <FormGrid cols={3}>
        {(["vi", "en", "zh"] as const).map((l) => (
          <FormField key={l} label={`Signature (${l.toUpperCase()})`} htmlFor={`bv-sig-${l}`}>
            <Input id={`bv-sig-${l}`} value={d.signature[l]} onChange={(e) => s.set("signature", { ...d.signature, [l]: e.target.value })} maxLength={300} />
          </FormField>
        ))}
      </FormGrid>
    </SettingsCard>
  );
}

export function ApprovalForm({ value, readOnly }: { value: AllSettings["approval"]; readOnly: boolean }) {
  const s = useSettingDraft("approval", value);
  const d = s.draft;
  const invalid = d.duplicate_warn_threshold >= d.duplicate_block_threshold;
  return (
    <SettingsCard
      title="Content approval"
      description="Rules every caption passes before it can be scheduled or published."
      dirty={s.dirty}
      saving={s.save.isPending}
      readOnly={readOnly}
      onSave={() => !invalid && s.save.mutate()}
      onReset={s.reset}
    >
      <Notice tone="policy">Human approval before publishing is always required and cannot be switched off.</Notice>
      <ToggleRow
        label="Approver must be a different person"
        hint="The author of a draft cannot approve it (four-eyes review)."
        checked={d.require_distinct_approver}
        onChange={(v) => s.set("require_distinct_approver", v)}
      />
      <ToggleRow
        label="Require a sponsorship disclosure on campaign content"
        hint="Posts linked to a campaign cannot be submitted without a clear disclosure."
        checked={d.require_disclosure_for_campaign_content}
        onChange={(v) => s.set("require_disclosure_for_campaign_content", v)}
      />
      <FormGrid>
        <FormField label="Warn when a caption is this similar to past content" htmlFor="ap-warn" hint={`${Math.round(d.duplicate_warn_threshold * 100)}% similarity, from 30% to 95%`}>
          <Input id="ap-warn" type="number" step={0.05} min={0.3} max={0.95} value={d.duplicate_warn_threshold} onChange={(e) => s.set("duplicate_warn_threshold", num(e.target.value, d.duplicate_warn_threshold))} />
        </FormField>
        <FormField
          label="Block submission at this similarity"
          htmlFor="ap-block"
          error={invalid ? "Must be higher than the warning threshold" : null}
          hint={`${Math.round(d.duplicate_block_threshold * 100)}% similarity, from 50% to 100%`}
        >
          <Input id="ap-block" type="number" step={0.05} min={0.5} max={1} value={d.duplicate_block_threshold} onChange={(e) => s.set("duplicate_block_threshold", num(e.target.value, d.duplicate_block_threshold))} />
        </FormField>
      </FormGrid>
    </SettingsCard>
  );
}

export function OperationsForms({ tasks, crm, readOnly }: { tasks: AllSettings["tasks"]; crm: AllSettings["crm"]; readOnly: boolean }) {
  const t = useSettingDraft("tasks", tasks);
  const c = useSettingDraft("crm", crm);
  return (
    <div className="space-y-6">
      <SettingsCard
        title="Daily task plan"
        description="The plan is generated at 00:05 studio time. It only creates work for people; it never acts on their behalf."
        dirty={t.dirty}
        saving={t.save.isPending}
        readOnly={readOnly}
        onSave={() => t.save.mutate()}
        onReset={t.reset}
      >
        <ToggleRow label="Generate the plan automatically each morning" hint="Managers can still generate it by hand from Daily tasks." checked={t.draft.generate_daily} onChange={(v) => t.set("generate_daily", v)} />
        <FormGrid>
          <FormField label="Verification due-soon window (hours)" htmlFor="ts-due" hint="Deliverable checks due within this window are marked high priority.">
            <Input id="ts-due" type="number" min={1} max={168} value={t.draft.verification_due_soon_hours} onChange={(e) => t.set("verification_due_soon_hours", num(e.target.value, t.draft.verification_due_soon_hours))} />
          </FormField>
          <FormField label="Follow-up tasks per day" htmlFor="ts-batch" hint="Upper limit, so follow-ups stay personal.">
            <Input id="ts-batch" type="number" min={1} max={200} value={t.draft.follow_up_batch_limit} onChange={(e) => t.set("follow_up_batch_limit", num(e.target.value, t.draft.follow_up_batch_limit))} />
          </FormField>
        </FormGrid>
      </SettingsCard>
      <SettingsCard
        title="Customer records"
        description="Defaults for the local and international CRM."
        dirty={c.dirty}
        saving={c.save.isPending}
        readOnly={readOnly}
        onSave={() => c.save.mutate()}
        onReset={c.reset}
      >
        <FormField label="Default follow-up after contact (days)" htmlFor="crm-days">
          <Input id="crm-days" type="number" min={1} max={90} value={c.draft.default_follow_up_days} onChange={(e) => c.set("default_follow_up_days", num(e.target.value, c.draft.default_follow_up_days))} className="max-w-[10rem]" />
        </FormField>
        <ToggleRow
          label="Require evidence when recording consent"
          hint="For example a screenshot reference or the form submission ID."
          checked={c.draft.require_consent_evidence}
          onChange={(v) => c.set("require_consent_evidence", v)}
        />
      </SettingsCard>
    </div>
  );
}
