import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, UserCheck } from "lucide-react";
import { SERVICE_CATEGORIES } from "@shared/constants";
import type { EligibilityCheck } from "@shared/campaign";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { enumOptions } from "@/hooks/useListQuery";
import { apiList, apiPost, isApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanize, t, tn } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { EligibilityChecklist, checksFromDetails } from "./fields";
import type { Campaign, CreatorOption, CustomerOption, Enrollment } from "./types";

interface CheckResult {
  eligible: boolean;
  checks: EligibilityCheck[];
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

export function EnrollDialog({ open, onOpenChange, campaign }: { open: boolean; onOpenChange: (o: boolean) => void; campaign: Campaign }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [referralCode, setReferralCode] = useState("");
  const [creatorId, setCreatorId] = useState<string | undefined>();
  const [category, setCategory] = useState<string | undefined>();
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [failure, setFailure] = useState<{ message: string; checks: EligibilityCheck[] } | null>(null);
  const q = useDebounced(search.trim());

  useEffect(() => {
    if (open) {
      setSearch("");
      setCustomer(null);
      setReferralCode("");
      setCreatorId(undefined);
      setCategory(undefined);
      setNotes("");
      setResult(null);
      setFailure(null);
    }
  }, [open]);

  // Any change to the inputs invalidates a previous eligibility check.
  useEffect(() => {
    setResult(null);
    setFailure(null);
  }, [customer?.id, referralCode, creatorId, category]);

  const customers = useQuery({
    queryKey: ["/customers", { q, page_size: 8, purpose: "enroll" }],
    queryFn: () => apiList<CustomerOption>("/customers", { q, page_size: 8 }),
    enabled: open && !customer && q.length >= 2,
  });

  const creators = useQuery({
    queryKey: ["/creators", { status: "approved,active", page_size: 100, purpose: "enroll" }],
    queryFn: () => apiList<CreatorOption>("/creators", { status: "approved,active", page_size: 100, sort: "display_name", order: "asc" }),
    enabled: open && can("creators:read"),
  });

  const body = () => ({
    customer_id: customer!.id,
    referral_code: referralCode.trim() || null,
    creator_id: creatorId ?? null,
    service_category: category ?? null,
  });

  const check = useMutation({
    mutationFn: () => apiPost<CheckResult>(`/campaigns/${campaign.id}/check-eligibility`, body()),
    onSuccess: (r) => {
      setResult(r);
      setFailure(null);
    },
    onError: (e) => notifyError(e, t("Could not check eligibility")),
  });

  const enroll = useMutation({
    mutationFn: () => apiPost<Enrollment>(`/campaigns/${campaign.id}/enrollments`, { ...body(), notes: notes.trim() || null }),
    onSuccess: (e) => {
      void qc.invalidateQueries({ queryKey: [`/campaigns/${campaign.id}/enrollments`] });
      void qc.invalidateQueries({ queryKey: ["campaign", campaign.id] });
      void qc.invalidateQueries({ queryKey: ["/campaigns"] });
      notifySuccess(t("Enrolled in slot #{n}", { n: e.slot_number }), t("{name} — record the service once it is completed.", { name: e.customer_name }));
      onOpenChange(false);
    },
    onError: (e) => {
      if (isApiError(e) && e.status === 422) {
        const failed = checksFromDetails(e.details);
        setFailure({ message: e.message, checks: failed });
        if (failed.length) setResult(null);
        return;
      }
      notifyError(e, t("Could not enroll the customer"));
    },
  });

  const categoryOptions = enumOptions(SERVICE_CATEGORIES).filter(
    (o) => !campaign.eligibility_criteria.eligible_service_categories.length || (campaign.eligibility_criteria.eligible_service_categories as string[]).includes(o.value),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("Enroll a customer")}</DialogTitle>
          <DialogDescription>
            {t("Eligibility is checked first and every check is shown. Enrollment takes the next free slot of {total}.", { total: campaign.total_slots })}
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-5 max-h-[64vh] space-y-4 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin">
          <FormField label={t("Customer")} htmlFor="en-search" required hint={customer ? undefined : t("Search by name, social handle, referral code, or an exact phone number or email.")}>
            {customer ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2">
                <div className="min-w-0 text-sm">
                  <div className="font-medium">{customer.display_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {humanize(customer.customer_type)} · {customer.self_reported_area || t("no area on record")} · {customer.marketing_consent ? t("consent yes") : t("consent no")}
                    {customer.referral_code ? ` · ${t("code {code}", { code: customer.referral_code })}` : ""}
                  </div>
                </div>
                <Button type="button" size="sm" variant="ghost" onClick={() => setCustomer(null)}>
                  {t("Change")}
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
                  {/* i18n-ignore: sample name and referral code */}
                  <Input id="en-search" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Linh, CELIE-4821…" autoComplete="off" />
                </div>
                {q.length >= 2 && (
                  <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border bg-surface scrollbar-thin">
                    {customers.isLoading ? (
                      <li className="px-3 py-2 text-sm text-muted-foreground">{t("Searching…")}</li>
                    ) : (customers.data?.data ?? []).length === 0 ? (
                      <li className="px-3 py-2 text-sm text-muted-foreground">{t("No customers found. Add the customer in Customers first.")}</li>
                    ) : (
                      customers.data!.data.map((cu) => (
                        <li key={cu.id}>
                          <button
                            type="button"
                            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                            onClick={() => setCustomer(cu)}
                          >
                            <span className="min-w-0">
                              <span className="font-medium">{cu.display_name}</span>
                              <span className="block text-xs text-muted-foreground">
                                {humanize(cu.customer_type)} · {cu.self_reported_area || t("no area")}
                                {cu.completed_bookings ? ` · ${tn(cu.completed_bookings, "{n} completed visit", "{n} completed visits")}` : ""}
                              </span>
                            </span>
                            {cu.referral_code && <Badge tone="muted">{cu.referral_code}</Badge>}
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                )}
              </div>
            )}
          </FormField>

          <FormGrid>
            <FormField
              label={t("Referral code")}
              htmlFor="en-ref"
              required={campaign.eligibility_criteria.requires_referral_code}
              hint={campaign.referral_enabled ? t("The referring customer's code, if any.") : t("Referral attribution is off for this campaign.")}
            >
              <Input id="en-ref" value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" />
            </FormField>
            <FormField label={t("Service category")} htmlFor="en-cat" hint={t("Optional; checked against eligible categories.")}>
              <SelectField id="en-cat" value={category} onValueChange={setCategory} options={categoryOptions} emptyLabel={t("Not specified")} />
            </FormField>
            {can("creators:read") && (
              <FormField
                label={t("Creator")}
                htmlFor="en-creator"
                required={campaign.eligibility_criteria.requires_creator_collaboration}
                hint={t("Only approved creators who agreed to sponsorship disclosure can enroll.")}
                className="sm:col-span-2"
              >
                <SelectField
                  id="en-creator"
                  value={creatorId}
                  onValueChange={setCreatorId}
                  emptyLabel={t("No creator")}
                  options={(creators.data?.data ?? []).map((cr) => ({ value: cr.id, label: `${cr.display_name} · @${cr.handle} (${humanize(cr.primary_platform)})` }))}
                />
              </FormField>
            )}
            <FormField label={t("Notes")} htmlFor="en-notes" className="sm:col-span-2">
              <Textarea id="en-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </FormField>
          </FormGrid>

          {result && (
            <div className="space-y-2">
              <div className={cn("flex items-center gap-2 text-sm font-medium", result.eligible ? "text-success" : "text-danger")}>
                <UserCheck className="size-4" />
                {result.eligible
                  ? t("Eligible — every check passed")
                  : tn(result.checks.filter((c) => !c.passed).length, "Not eligible — {n} check failed", "Not eligible — {n} checks failed")}
              </div>
              <EligibilityChecklist checks={result.checks} />
            </div>
          )}

          {failure && (
            <Notice tone="danger" title={failure.message}>
              {failure.checks.length > 0 ? (
                <EligibilityChecklist checks={failure.checks} className="mt-2" />
              ) : (
                t("The enrollment was refused. Check the campaign status and the customer's details.")
              )}
            </Notice>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button type="button" variant="outline" disabled={!customer} loading={check.isPending} onClick={() => check.mutate()}>
            {t("Check eligibility")}
          </Button>
          <Button type="button" disabled={!customer || !result?.eligible} loading={enroll.isPending} onClick={() => enroll.mutate()}>
            {t("Enroll")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
