import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CUSTOMER_TYPES, SERVICE_CATEGORIES } from "@shared/constants";
import { DEFAULT_CRITERIA, calculateCashback, validateEconomics, type EligibilityCriteria } from "@shared/campaign";
import { formatVND } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField, FormGrid, FormSection } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { ChipInput } from "@/components/data/ChipInput";
import { enumOptions } from "@/hooks/useListQuery";
import { apiPatch, apiPost } from "@/lib/api";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { formatInt, t, tn, tx } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { CheckGroup, MoneyInput, ToggleRow } from "./fields";
import type { Campaign } from "./types";

interface FormState {
  name: string;
  description: string;
  starts_at: string;
  ends_at: string;
  total_slots: string;
  max_service_value: number | null;
  effective_price: number | null;
  max_cashback: number | null;
  criteria: EligibilityCriteria;
  disclosure_text: string;
  terms: string;
  verification_window_days: string;
  requires_creator_verification: boolean;
  referral_enabled: boolean;
}

function initialState(c?: Campaign | null): FormState {
  return {
    name: c?.name ?? "",
    description: c?.description ?? "",
    starts_at: toLocalInput(c?.starts_at),
    ends_at: toLocalInput(c?.ends_at),
    total_slots: String(c?.total_slots ?? 50),
    max_service_value: c?.max_service_value ?? 300_000,
    effective_price: c?.effective_price ?? 68_000,
    max_cashback: c?.max_cashback ?? 232_000,
    criteria: { ...DEFAULT_CRITERIA, ...(c?.eligibility_criteria ?? {}) },
    disclosure_text: c?.disclosure_text ?? "",
    terms: c?.terms ?? "",
    verification_window_days: String(c?.verification_window_days ?? 7),
    requires_creator_verification: c?.requires_creator_verification ?? false,
    referral_enabled: c?.referral_enabled ?? true,
  };
}

const CATEGORY_OPTIONS = enumOptions(SERVICE_CATEGORIES);
const CUSTOMER_TYPE_OPTIONS = enumOptions(CUSTOMER_TYPES);

export function CampaignFormDialog({ open, onOpenChange, campaign }: { open: boolean; onOpenChange: (o: boolean) => void; campaign?: Campaign | null }) {
  const qc = useQueryClient();
  const editing = !!campaign;
  const [f, setF] = useState<FormState>(() => initialState(campaign));
  const [example, setExample] = useState<number | null>(null);
  const economicsLocked = editing && (campaign?.stats.total_enrollments ?? 0) > 0;

  useEffect(() => {
    if (open) {
      setF(initialState(campaign));
      setExample(null);
    }
  }, [open, campaign]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const setCriteria = <K extends keyof EligibilityCriteria>(k: K, v: EligibilityCriteria[K]) => setF((prev) => ({ ...prev, criteria: { ...prev.criteria, [k]: v } }));

  const economics = f.max_service_value !== null && f.effective_price !== null && f.max_cashback !== null ? { max_service_value: f.max_service_value, effective_price: f.effective_price, max_cashback: f.max_cashback } : null;
  // validateEconomics returns fixed English messages from shared/campaign.ts; both are in the dictionary.
  const economicsErrors = economics ? validateEconomics(economics).map((m) => t(m)) : [t("Enter all three amounts.")];
  const exampleValue = example ?? f.max_service_value ?? 0;
  const exampleQuote = economics && !economicsErrors.length ? calculateCashback(exampleValue, economics) : null;
  const slotsUsed = campaign?.stats.slots_used ?? 0;

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        name: f.name.trim(),
        description: f.description.trim() || null,
        starts_at: f.starts_at ? fromLocalInput(f.starts_at) : null,
        ends_at: f.ends_at ? fromLocalInput(f.ends_at) : null,
        total_slots: Number(f.total_slots),
        eligibility_criteria: f.criteria,
        disclosure_text: f.disclosure_text.trim(),
        terms: f.terms.trim() || null,
        verification_window_days: Number(f.verification_window_days),
        requires_creator_verification: f.requires_creator_verification,
        referral_enabled: f.referral_enabled,
      };
      if (!economicsLocked && economics) Object.assign(body, economics);
      return editing ? apiPatch<Campaign>(`/campaigns/${campaign!.id}`, body) : apiPost<Campaign>("/campaigns", body);
    },
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ["/campaigns"] });
      qc.setQueryData(["campaign", c.id], c);
      notifySuccess(editing ? t("Campaign updated") : t("Campaign created"), editing ? undefined : t("It starts as a draft. Activate it from the campaign page when ready."));
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not save the campaign")),
  });

  const disclosureTooShort = f.disclosure_text.trim().length < 10;
  const canSubmit = !!f.name.trim() && !disclosureTooShort && (economicsLocked || !economicsErrors.length) && Number(f.total_slots) >= Math.max(1, slotsUsed);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (canSubmit) save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit {name}", { name: campaign!.name }) : t("New campaign")}</DialogTitle>
            <DialogDescription>
              {t("Campaigns start as drafts. Every enrollment is checked against these criteria, and every service and payout is verified by a person.")}
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-5 max-h-[64vh] space-y-6 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin">
            <FormSection title={t("Campaign")}>
              <FormGrid>
                <FormField label={t("Name")} htmlFor="cf-name" required className="sm:col-span-2">
                  <Input id="cf-name" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} required placeholder="The First Celie Girls" />
                </FormField>
                <FormField label={t("Description")} htmlFor="cf-desc" className="sm:col-span-2">
                  <Textarea id="cf-desc" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} />
                </FormField>
                <FormField label={t("Starts")} htmlFor="cf-start" hint={t("Studio time (UTC+7). Empty: starts when activated.")}>
                  <Input id="cf-start" type="datetime-local" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} />
                </FormField>
                <FormField label={t("Ends")} htmlFor="cf-end" hint={t("Empty: runs until ended or slots run out.")}>
                  <Input id="cf-end" type="datetime-local" value={f.ends_at} onChange={(e) => set("ends_at", e.target.value)} />
                </FormField>
                <FormField
                  label={t("Total slots")}
                  htmlFor="cf-slots"
                  required
                  hint={slotsUsed ? t("{n} already in use; cannot go lower.", { n: formatInt(slotsUsed) }) : t("Limited slots; one per customer.")}
                >
                  <Input
                    id="cf-slots"
                    type="number"
                    min={Math.max(1, slotsUsed)}
                    max={10000}
                    className="num"
                    value={f.total_slots}
                    onChange={(e) => set("total_slots", e.target.value)}
                    required
                  />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title={t("Economics")} description={t("Cashback = min(service value, max eligible value) − effective price, capped at max cashback.")}>
              {economicsLocked && (
                <Notice tone="warning" title={t("Economics are locked")}>
                  {tn(
                    campaign!.stats.total_enrollments,
                    "{n} customer has enrolled on these terms, so the amounts can no longer change. Create a new campaign for different economics.",
                    "{n} customers have enrolled on these terms, so the amounts can no longer change. Create a new campaign for different economics.",
                  )}
                </Notice>
              )}
              <FormGrid cols={3}>
                <FormField label={t("Max eligible service value")} htmlFor="cf-max" required>
                  <MoneyInput id="cf-max" value={f.max_service_value} onChange={(v) => set("max_service_value", v)} disabled={economicsLocked} />
                </FormField>
                <FormField label={t("Effective price")} htmlFor="cf-eff" required hint={t("What the customer pays after cashback")}>
                  <MoneyInput id="cf-eff" value={f.effective_price} onChange={(v) => set("effective_price", v)} disabled={economicsLocked} />
                </FormField>
                <FormField label={t("Max cashback")} htmlFor="cf-cb" required>
                  <MoneyInput id="cf-cb" value={f.max_cashback} onChange={(v) => set("max_cashback", v)} disabled={economicsLocked} />
                </FormField>
              </FormGrid>
              {!economicsLocked && economicsErrors.length > 0 && (
                <Notice tone="danger" title={t("Economics are inconsistent")}>
                  <ul className="list-disc pl-4">
                    {economicsErrors.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {exampleQuote && (
                <div className="rounded-md border border-border bg-muted/50 p-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <FormField label={t("Example service value")} htmlFor="cf-example" className="w-48">
                      <MoneyInput id="cf-example" value={exampleValue} onChange={(v) => setExample(v ?? 0)} />
                    </FormField>
                    <p className="pb-1.5 text-sm">
                      {tx("Cashback {cashback} · customer pays {cost}", {
                        cashback: <strong className="num text-cherry">{formatVND(exampleQuote.cashback)}</strong>,
                        cost: <strong className="num">{formatVND(exampleQuote.customer_net_cost)}</strong>,
                      })}
                      {exampleQuote.over_cap_amount > 0 && (
                        <span className="text-muted-foreground"> · {t("{amount} above the eligible cap is paid in full", { amount: formatVND(exampleQuote.over_cap_amount) })}</span>
                      )}
                    </p>
                  </div>
                </div>
              )}
            </FormSection>

            <FormSection title={t("Eligibility")} description={t("Checked automatically at enrollment; staff see every check that passed or failed.")}>
              <Notice tone="policy" title={t("Reviews are never a condition")}>
                {t(
                  "Reviews and ratings — including Google reviews — can never be required for eligibility, cashback or collaboration. There is no such option here, and the API rejects any attempt to add one.",
                )}
              </Notice>
              <div className="divide-y divide-border">
                <ToggleRow
                  id="cf-new"
                  label={t("New customers only")}
                  hint={t("No completed visits on record before enrolling.")}
                  checked={f.criteria.new_customers_only}
                  onCheckedChange={(v) => setCriteria("new_customers_only", v)}
                />
                <ToggleRow
                  id="cf-consent"
                  label={t("Requires marketing consent")}
                  hint={t("Only customers who opted in to marketing messages.")}
                  checked={f.criteria.requires_marketing_consent}
                  onCheckedChange={(v) => setCriteria("requires_marketing_consent", v)}
                />
                <ToggleRow
                  id="cf-refcode"
                  label={t("Requires a referral code")}
                  hint={t("A valid code from another customer; self-referral is rejected.")}
                  checked={f.criteria.requires_referral_code}
                  onCheckedChange={(v) => setCriteria("requires_referral_code", v)}
                />
                <ToggleRow
                  id="cf-collab"
                  label={t("Requires a creator collaboration")}
                  hint={t("Only creators with a separately agreed collaboration on record.")}
                  checked={f.criteria.requires_creator_collaboration}
                  onCheckedChange={(v) => setCriteria("requires_creator_collaboration", v)}
                />
              </div>
              <FormGrid>
                <FormField label={t("Customer types")} hint={t("None selected: any type.")}>
                  <CheckGroup options={CUSTOMER_TYPE_OPTIONS} value={f.criteria.customer_types} onChange={(v) => setCriteria("customer_types", v)} />
                </FormField>
                <FormField label={t("Eligible service categories")} hint={t("None selected: any service.")}>
                  <CheckGroup options={CATEGORY_OPTIONS} value={f.criteria.eligible_service_categories} onChange={(v) => setCriteria("eligible_service_categories", v)} />
                </FormField>
                <FormField
                  label={t("Allowed areas")}
                  htmlFor="cf-areas"
                  className="sm:col-span-2"
                  hint={t("Matched against the customer's self-reported area, ignoring accents and “Quận/District”. None: any area.")}
                >
                  {/* i18n-ignore: Vietnamese district names, the same in both languages */}
                  <ChipInput id="cf-areas" value={f.criteria.allowed_areas} onChange={(v) => setCriteria("allowed_areas", v)} placeholder="Tân Phú, Tân Bình…" max={50} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title={t("Disclosure & verification")}>
              <FormField
                label={t("Sponsorship disclosure")}
                htmlFor="cf-disclosure"
                required
                error={f.disclosure_text && disclosureTooShort ? t("At least 10 characters.") : null}
                hint={t("Shown to customers and creators. Every sponsored post must carry a clear disclosure.")}
              >
                <Textarea
                  id="cf-disclosure"
                  rows={3}
                  value={f.disclosure_text}
                  onChange={(e) => set("disclosure_text", e.target.value)}
                  maxLength={1000}
                  required
                  placeholder={t("#ad · Hợp tác cùng Celie Nail Studio — I received cashback on my service through The First Celie Girls.")}
                />
              </FormField>
              <FormField label={t("Terms")} htmlFor="cf-terms">
                <Textarea id="cf-terms" rows={3} value={f.terms} onChange={(e) => set("terms", e.target.value)} maxLength={5000} />
              </FormField>
              <FormGrid>
                <FormField label={t("Verification window (days)")} htmlFor="cf-window" required hint={t("Time after the service for creators to post agreed deliverables.")}>
                  <Input
                    id="cf-window"
                    type="number"
                    min={1}
                    max={60}
                    className="num"
                    value={f.verification_window_days}
                    onChange={(e) => set("verification_window_days", e.target.value)}
                    required
                  />
                </FormField>
              </FormGrid>
              <div className="divide-y divide-border">
                <ToggleRow
                  id="cf-creatorverif"
                  label={t("Requires creator verification")}
                  hint={t("Cashback is verified only after a person checks the creator's agreed deliverables and disclosure.")}
                  checked={f.requires_creator_verification}
                  onCheckedChange={(v) => set("requires_creator_verification", v)}
                />
                <ToggleRow
                  id="cf-ref"
                  label={t("Referral attribution")}
                  hint={t("Record which customer referred each enrollment.")}
                  checked={f.referral_enabled}
                  onCheckedChange={(v) => set("referral_enabled", v)}
                />
              </div>
            </FormSection>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!canSubmit}>
              {editing ? t("Save changes") : t("Create draft")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
