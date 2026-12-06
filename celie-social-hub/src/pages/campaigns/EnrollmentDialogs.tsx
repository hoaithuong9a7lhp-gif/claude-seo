import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SERVICE_CATEGORIES } from "@shared/constants";
import { calculateCashback } from "@shared/campaign";
import { formatVND } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { MoneyText } from "@/components/data/Text";
import { enumOptions } from "@/hooks/useListQuery";
import { apiList, apiPost, isApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/lib/dates";
import { humanize, t } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { MoneyInput } from "./fields";
import type { Campaign, Enrollment } from "./types";

interface BookingOption {
  id: string;
  service_name: string;
  service_category: string | null;
  scheduled_at: string;
  status: string;
  price_quoted: number | null;
  price_final: number | null;
  campaign_enrollment_id: string | null;
}

function useInvalidateEnrollments(campaignId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: [`/campaigns/${campaignId}/enrollments`] });
    void qc.invalidateQueries({ queryKey: ["campaign", campaignId] });
    void qc.invalidateQueries({ queryKey: ["/campaigns"] });
    void qc.invalidateQueries({ queryKey: ["/cashback"] });
  };
}

const nowLocal = () => toLocalInput(new Date().toISOString());

/** Records the completed service value; the cashback is computed from the campaign economics. */
export function CompleteServiceDialog({ enrollment, campaign, onOpenChange }: { enrollment: Enrollment | null; campaign: Campaign; onOpenChange: (o: boolean) => void }) {
  const { can } = useAuth();
  const invalidate = useInvalidateEnrollments(campaign.id);
  const [value, setValue] = useState<number | null>(null);
  const [date, setDate] = useState(nowLocal);
  const [bookingId, setBookingId] = useState<string | undefined>();
  const [category, setCategory] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (enrollment) {
      setValue(enrollment.service_value);
      setDate(nowLocal());
      setBookingId(enrollment.booking_id ?? undefined);
      setCategory(undefined);
      setError(null);
    }
  }, [enrollment]);

  const bookings = useQuery({
    queryKey: ["/bookings", { customer_id: enrollment?.customer_id, page_size: 20, purpose: "complete-service" }],
    queryFn: () => apiList<BookingOption>("/bookings", { customer_id: enrollment!.customer_id, page_size: 20 }),
    enabled: !!enrollment && can("bookings:read"),
  });
  const bookingOptions = (bookings.data?.data ?? []).filter((b) => !b.campaign_enrollment_id || b.campaign_enrollment_id === enrollment?.id);

  function pickBooking(id: string | undefined) {
    setBookingId(id);
    const b = bookingOptions.find((x) => x.id === id);
    if (!b) return;
    const price = b.price_final ?? b.price_quoted;
    if (price !== null && price !== undefined) setValue(price);
    setDate(toLocalInput(b.scheduled_at));
    if (b.service_category && (SERVICE_CATEGORIES as readonly string[]).includes(b.service_category)) setCategory(b.service_category);
  }

  const quote = value !== null ? calculateCashback(value, campaign) : null;
  const allowedCategories = campaign.eligibility_criteria.eligible_service_categories as string[];
  const categoryOptions = enumOptions(SERVICE_CATEGORIES).filter((o) => !allowedCategories.length || allowedCategories.includes(o.value));

  const save = useMutation({
    mutationFn: () =>
      apiPost<Enrollment & { quote: { cashback: number } }>(`/enrollments/${enrollment!.id}/complete-service`, {
        service_value: value,
        service_date: fromLocalInput(date) ?? undefined,
        booking_id: bookingId ?? null,
        service_category: category ?? null,
      }),
    onSuccess: (r) => {
      invalidate();
      notifySuccess(
        t("Service recorded"),
        r.status === "pending_verification"
          ? t("Cashback {amount} awaits creator deliverable verification.", { amount: formatVND(r.quote.cashback) })
          : t("Cashback {amount} — ready for manual verification.", { amount: formatVND(r.quote.cashback) }),
      );
      onOpenChange(false);
    },
    onError: (e) => {
      if (isApiError(e) && (e.status === 422 || e.status === 400 || e.status === 409)) setError([e.message, ...e.detailLines].join(" — "));
      else notifyError(e, t("Could not record the service"));
    },
  });

  return (
    <Dialog open={!!enrollment} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t("Record completed service")}</DialogTitle>
          <DialogDescription>
            {t("Slot #{slot} · {name}. Enter what the service actually cost; cashback is calculated from the campaign economics.", {
              slot: enrollment?.slot_number ?? "",
              name: enrollment?.customer_name ?? "",
            })}
          </DialogDescription>
        </DialogHeader>
        <FormGrid>
          {can("bookings:read") && (
            <FormField label={t("Booking")} htmlFor="cs-booking" className="sm:col-span-2" hint={t("Optional. Picking one fills in its price, time and category.")}>
              <SelectField
                id="cs-booking"
                value={bookingId}
                onValueChange={pickBooking}
                emptyLabel={t("No booking")}
                options={bookingOptions.map((b) => ({
                  value: b.id,
                  label: `${formatDateTime(b.scheduled_at)} · ${b.service_name} (${humanize(b.status)})${b.price_final ?? b.price_quoted ? ` · ${formatVND(b.price_final ?? b.price_quoted)}` : ""}`,
                }))}
              />
            </FormField>
          )}
          <FormField label={t("Service value")} htmlFor="cs-value" required>
            <MoneyInput id="cs-value" value={value} onChange={setValue} required />
          </FormField>
          <FormField label={t("Service date")} htmlFor="cs-date" required hint={t("Studio time. Starts the creator verification window.")}>
            <Input id="cs-date" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required />
          </FormField>
          <FormField label={t("Service category")} htmlFor="cs-cat" className="sm:col-span-2">
            <SelectField id="cs-cat" value={category} onValueChange={setCategory} options={categoryOptions} emptyLabel={t("Not specified")} />
          </FormField>
        </FormGrid>
        {quote && (
          <div className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-muted/40 text-sm">
            <QuoteCell label={t("Eligible value")} value={quote.eligible_value} />
            <QuoteCell label={t("Cashback")} value={quote.cashback} strong />
            <QuoteCell label={t("Customer pays")} value={quote.customer_net_cost} />
          </div>
        )}
        {quote && quote.cashback === 0 && (
          <Notice tone="warning">{t("The service value is at or below the effective price, so there is no cashback for this enrollment.")}</Notice>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button disabled={value === null || !date} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Record service")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function QuoteCell({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <MoneyText value={value} className={cn("text-[15px]", strong && "font-semibold text-cherry")} />
    </div>
  );
}

/** Manual verification of a completed service (campaigns:verify). */
export function VerifyEnrollmentDialog({ enrollment, campaign, onOpenChange }: { enrollment: Enrollment | null; campaign: Campaign; onOpenChange: (o: boolean) => void }) {
  const invalidate = useInvalidateEnrollments(campaign.id);
  const [decision, setDecision] = useState<"verified" | "rejected">("verified");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (enrollment) {
      setDecision("verified");
      setNotes("");
      setError(null);
    }
  }, [enrollment]);

  const save = useMutation({
    mutationFn: () => apiPost<Enrollment & { payout_id: string | null }>(`/enrollments/${enrollment!.id}/verify`, { decision, notes: notes.trim() || null }),
    onSuccess: (r) => {
      invalidate();
      notifySuccess(
        decision === "verified" ? t("Enrollment verified") : t("Enrollment rejected"),
        decision === "verified"
          ? r.payout_id
            ? t("A pending cashback payout was created for approval.")
            : t("No cashback is due for this service.")
          : t("The slot is released."),
      );
      onOpenChange(false);
    },
    onError: (e) => {
      if (isApiError(e) && (e.status === 422 || e.status === 400 || e.status === 409)) setError([e.message, ...e.detailLines].join(" — "));
      else notifyError(e, t("Could not save the decision"));
    },
  });

  const collabOpen = !!enrollment?.collaboration_status && !["verified", "cancelled"].includes(enrollment.collaboration_status);

  return (
    <Dialog open={!!enrollment} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t("Verify enrollment")}</DialogTitle>
          <DialogDescription>
            {t(
              "Slot #{slot} · {name}. Confirm the service took place as recorded. Verification creates a pending cashback payout that a manager approves separately.",
              { slot: enrollment?.slot_number ?? "", name: enrollment?.customer_name ?? "" },
            )}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/40 p-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">{t("Service value")}</dt>
            <dd>
              <MoneyText value={enrollment?.service_value} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("Cashback")}</dt>
            <dd>
              <MoneyText value={enrollment?.cashback_amount} className="font-semibold text-cherry" />
            </dd>
          </div>
          {enrollment?.creator_name && (
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">{t("Creator collaboration")}</dt>
              <dd className="flex items-center gap-2">
                {enrollment.creator_name}
                {enrollment.collaboration_status ? <StatusBadge status={enrollment.collaboration_status} /> : <span className="text-subtle">{t("none recorded")}</span>}
              </dd>
            </div>
          )}
        </dl>
        {collabOpen && decision === "verified" && (
          <Notice tone="warning" title={t("Creator deliverables are not verified yet")}>
            {t("Verify the creator's agreed deliverables and disclosure first (Creators → Collaborations); the API refuses verification until then.")}
          </Notice>
        )}
        <div className="flex gap-2" role="radiogroup" aria-label={t("Decision")}>
          {(["verified", "rejected"] as const).map((d) => (
            <Button key={d} type="button" variant={decision === d ? (d === "rejected" ? "destructive" : "default") : "outline"} role="radio" aria-checked={decision === d} onClick={() => setDecision(d)}>
              {d === "verified" ? t("Verify") : t("Reject")}
            </Button>
          ))}
        </div>
        <FormField label={t("Notes")} htmlFor="ve-notes" required={decision === "rejected"} hint={decision === "rejected" ? t("Explain why the enrollment is rejected.") : t("Optional.")}>
          <Textarea id="ve-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </FormField>
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button
            variant={decision === "rejected" ? "destructive" : "default"}
            disabled={decision === "rejected" && !notes.trim()}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {decision === "verified" ? t("Verify enrollment") : t("Reject enrollment")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelEnrollmentDialog({ enrollment, campaign, onOpenChange }: { enrollment: Enrollment | null; campaign: Campaign; onOpenChange: (o: boolean) => void }) {
  const invalidate = useInvalidateEnrollments(campaign.id);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (enrollment) setReason("");
  }, [enrollment]);

  const save = useMutation({
    mutationFn: () => apiPost<Enrollment>(`/enrollments/${enrollment!.id}/cancel`, { reason: reason.trim() }),
    onSuccess: () => {
      invalidate();
      notifySuccess(t("Enrollment cancelled"), t("The slot is released; any unpaid cashback and open collaborations were cancelled."));
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not cancel the enrollment")),
  });

  return (
    <Dialog open={!!enrollment} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("Cancel enrollment")}</DialogTitle>
          <DialogDescription>
            {t(
              "Slot #{slot} · {name}. The slot is released, pending or approved cashback is cancelled, and open creator collaborations for this enrollment are cancelled.",
              { slot: enrollment?.slot_number ?? "", name: enrollment?.customer_name ?? "" },
            )}
          </DialogDescription>
        </DialogHeader>
        <FormField label={t("Reason")} htmlFor="ce-reason" required>
          <Textarea id="ce-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Keep enrollment")}
          </Button>
          <Button variant="destructive" disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Cancel enrollment")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
