import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { CONSENT_CHANNELS, CONSENT_SOURCES, LEAD_STATUSES } from "@shared/constants";
import { FormField, FormGrid, Notice } from "@/components/data";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { enumOptions } from "@/hooks/useListQuery";
import { ApiError, apiPost } from "@/lib/api";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { t, tx } from "@/lib/i18n";
import { CONSENT_CHANNEL_LABELS, CONSENT_SOURCE_LABELS, channelLabel, type CustomerDetail, type CustomerRow, type RevealedContact } from "./types";

/** Message for an API error, including validation lines. */
function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const lines = e.detailLines;
    return lines.length ? `${e.message} — ${lines.join("; ")}` : e.message;
  }
  return e instanceof Error ? e.message : t("Something went wrong");
}

// ---------------------------------------------------------------------------
// Reveal contact
// ---------------------------------------------------------------------------

export function RevealContactDialog({
  open,
  onOpenChange,
  customer,
  onRevealed,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customer: CustomerDetail;
  onRevealed: (c: RevealedContact) => void;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  const reveal = useMutation({
    mutationFn: () => apiPost<RevealedContact>(`/customers/${customer.id}/reveal-contact`, { reason: reason.trim() }),
    onSuccess: (data) => {
      onRevealed(data);
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not reveal contact details")),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            reveal.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("Reveal contact details")}</DialogTitle>
            <DialogDescription>
              {t("Every reveal is written to the audit log with your name, the time and your reason. Details are shown on this screen only and are not stored in your browser.")}
            </DialogDescription>
          </DialogHeader>
          <FormField label={t("Reason")} htmlFor="rv-reason" required hint={t("e.g. confirming tomorrow's booking by phone.")}>
            <Input id="rv-reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={200} required autoFocus />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={reveal.isPending} disabled={reason.trim().length < 3}>
              <ShieldAlert /> {t("Reveal and log")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

export type ConsentAction = "grant" | "update" | "withdraw";

export function ConsentDialog({
  open,
  onOpenChange,
  customer,
  action,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customer: CustomerDetail;
  action: ConsentAction;
}) {
  const qc = useQueryClient();
  const [channels, setChannels] = useState<string[]>([]);
  const [source, setSource] = useState("");
  const [evidence, setEvidence] = useState("");
  const [error, setError] = useState<string | null>(null);

  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setChannels(action === "update" ? customer.consent_channels : []);
      setSource("");
      setEvidence("");
      setError(null);
    }
    wasOpen.current = open;
  }, [open, action, customer.consent_channels]);

  const save = useMutation({
    mutationFn: () => apiPost<CustomerRow>(`/customers/${customer.id}/consent`, { action, channels: action === "withdraw" ? [] : channels, source, evidence: evidence.trim() || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["customer", customer.id] });
      void qc.invalidateQueries({ queryKey: ["/customers"] });
      notifySuccess(
        action === "withdraw" ? t("Consent withdrawn") : action === "grant" ? t("Consent recorded") : t("Consent updated"),
        action === "withdraw" ? t("Scheduled marketing follow-ups were stopped.") : undefined,
      );
      onOpenChange(false);
    },
    onError: (e) => setError(errorText(e)),
  });

  const title = action === "grant" ? t("Record marketing consent") : action === "update" ? t("Update consented channels") : t("Withdraw marketing consent");
  const needsChannels = action !== "withdraw";
  const valid = !!source && (!needsChannels || channels.length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form
          className="contents"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setError(null);
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {action === "withdraw"
                ? t(
                    "{name} will receive no marketing contact on any channel. Open follow-up tasks are skipped. Service messages (e.g. booking confirmations) are still allowed.",
                    { name: customer.display_name },
                  )
                : t("Record only what the customer actually agreed to, and how. This is added to their consent history.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {needsChannels && (
              <FormField label={t("Channels the customer agreed to")} required>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {CONSENT_CHANNELS.map((ch) => (
                    <label key={ch} className="flex items-center gap-1.5 text-[13px]">
                      <Checkbox
                        checked={channels.includes(ch)}
                        onCheckedChange={(v) => setChannels((prev) => (v === true ? Array.from(new Set([...prev, ch])) : prev.filter((c) => c !== ch)))}
                      />
                      {CONSENT_CHANNEL_LABELS[ch]}
                    </label>
                  ))}
                </div>
              </FormField>
            )}
            <FormGrid cols={2}>
              <FormField label={action === "withdraw" ? t("How they asked") : t("How consent was given")} required>
                <SelectField value={source} onValueChange={(v) => setSource(v ?? "")} options={enumOptions(CONSENT_SOURCES, CONSENT_SOURCE_LABELS)} placeholder={t("Choose…")} aria-label={t("Source")} />
              </FormField>
              <FormField label={t("Evidence")} htmlFor="cs-evidence" hint={t("Form ID, message date, card number…")}>
                <Input id="cs-evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={500} />
              </FormField>
            </FormGrid>
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" variant={action === "withdraw" ? "destructive" : "default"} loading={save.isPending} disabled={!valid}>
              {action === "withdraw" ? t("Withdraw consent") : t("Save consent")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Log contact
// ---------------------------------------------------------------------------

export function LogContactDialog({ open, onOpenChange, customer }: { open: boolean; onOpenChange: (o: boolean) => void; customer: CustomerDetail }) {
  const qc = useQueryClient();
  const [channel, setChannel] = useState("");
  const [purpose, setPurpose] = useState<"marketing" | "service">("service");
  const [nextFollowUp, setNextFollowUp] = useState("");
  const [leadStatus, setLeadStatus] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setChannel(customer.consent_channels[0] ?? "");
      setPurpose(customer.marketing_consent ? "marketing" : "service");
      setNextFollowUp("");
      setLeadStatus(undefined);
      setError(null);
    }
    wasOpen.current = open;
  }, [open, customer.consent_channels, customer.marketing_consent]);

  const consented = customer.marketing_consent && customer.consent_channels.includes(channel);
  const blocked = purpose === "marketing" && !!channel && !consented;

  const save = useMutation({
    mutationFn: () =>
      apiPost<CustomerRow>(`/customers/${customer.id}/contact-log`, {
        channel,
        purpose,
        next_follow_up_at: fromLocalInput(nextFollowUp),
        ...(leadStatus ? { lead_status: leadStatus } : {}),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["customer", customer.id] });
      void qc.invalidateQueries({ queryKey: ["/customers"] });
      notifySuccess(t("Contact logged"), t("Any open follow-up task for this customer was marked done."));
      onOpenChange(false);
    },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("Log contact with {name}", { name: customer.display_name })}</DialogTitle>
            <DialogDescription>{t("Record a message or call you made yourself. The hub does not send anything; it only keeps the record.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <FormGrid cols={2}>
              <FormField label={t("Channel")} required>
                <SelectField
                  value={channel}
                  onValueChange={(v) => setChannel(v ?? "")}
                  options={CONSENT_CHANNELS.map((c) => ({
                    value: c,
                    label: customer.marketing_consent && customer.consent_channels.includes(c) ? t("{channel} · consented", { channel: channelLabel(c) }) : channelLabel(c),
                  }))}
                  placeholder={t("Choose…")}
                  aria-label={t("Channel")}
                />
              </FormField>
              <FormField label={t("Purpose")} required>
                <SelectField
                  value={purpose}
                  onValueChange={(v) => setPurpose((v as "marketing" | "service") ?? "service")}
                  options={[
                    { value: "service", label: t("Service (booking, reply, aftercare)") },
                    { value: "marketing", label: t("Marketing (offer, news, invitation)") },
                  ]}
                  aria-label={t("Purpose")}
                />
              </FormField>
              <FormField label={t("Next follow-up")} htmlFor="lc-next" hint={t("Leave empty to clear the follow-up date.")}>
                <Input id="lc-next" type="datetime-local" value={nextFollowUp} min={toLocalInput(new Date().toISOString())} onChange={(e) => setNextFollowUp(e.target.value)} />
              </FormField>
              <FormField label={t("Lead status")} hint={customer.lead_status === "new" ? t("Moves to “contacted” if left unchanged.") : undefined}>
                <SelectField value={leadStatus} onValueChange={setLeadStatus} options={enumOptions(LEAD_STATUSES)} emptyLabel={t("Keep as is")} aria-label={t("Lead status")} />
              </FormField>
            </FormGrid>
            {blocked && (
              <Notice tone="warning" title={t("No marketing consent on this channel")}>
                {customer.marketing_consent
                  ? t("{name} consented to {channels} only.", { name: customer.display_name, channels: customer.consent_channels.map(channelLabel).join(", ") })
                  : t("{name} has not given marketing consent.", { name: customer.display_name })}{" "}
                {t("Only a service message can be logged here.")}
              </Notice>
            )}
            {error && (
              <Notice tone="danger" title={t("Not logged")}>
                {error}
              </Notice>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!channel}>
              {t("Log contact")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Erase
// ---------------------------------------------------------------------------

const ERASURE_REASONS = [
  { value: "customer_request", label: t("The customer asked to be erased") },
  { value: "staff_correction", label: t("Entered in error") },
  { value: "retention_policy", label: t("Retention period ended") },
];

export function EraseDialog({
  open,
  onOpenChange,
  customer,
  onErased,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customer: CustomerDetail;
  onErased: (mode: "deleted" | "anonymized") => void;
}) {
  const [confirmName, setConfirmName] = useState("");
  const [via, setVia] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setConfirmName("");
      setVia("");
      setError(null);
    }
  }, [open]);

  const hasFinancial = customer.enrollments.some((e) => e.payout_status === "approved" || e.payout_status === "paid");

  const erase = useMutation({
    mutationFn: () => apiPost<{ mode: "deleted" | "anonymized" }>(`/customers/${customer.id}/erase`, { requested_via: via, confirm_display_name: confirmName }),
    onSuccess: (r) => {
      onOpenChange(false);
      onErased(r.mode);
    },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !erase.isPending && onOpenChange(o)}>
      <DialogContent size="md">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            erase.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("Erase {name}", { name: customer.display_name })}</DialogTitle>
            <DialogDescription>{t("Permanently removes this person's personal data. This cannot be undone.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-[13px]">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>{t("Conversations are deleted and booking / enrollment notes are cleared.")}</li>
              <li>
                {tx("{condition}, the record is deleted entirely.", {
                  condition: <span className="font-medium text-foreground">{t("If no cashback was approved or paid")}</span>,
                })}
              </li>
              <li>
                {tx("{condition}, the record is anonymised instead: name, contacts, notes, tags and consent history are wiped, and only the amounts are kept for accounting.", {
                  condition: <span className="font-medium text-foreground">{t("If cashback was approved or paid")}</span>,
                })}
              </li>
              <li>{t("A one-way hash of the erasure is logged so the request can be evidenced without keeping the data.")}</li>
            </ul>
            <Notice tone={hasFinancial ? "warning" : "info"}>
              {hasFinancial ? t("This customer has approved or paid cashback, so the record will be anonymised.") : t("No approved or paid cashback was found, so the record should be deleted.")}
            </Notice>
            <FormField label={t("Reason")} required>
              <SelectField value={via} onValueChange={(v) => setVia(v ?? "")} options={ERASURE_REASONS} placeholder={t("Choose…")} aria-label={t("Erasure reason")} />
            </FormField>
            <FormField label={t("Type “{name}” to confirm", { name: customer.display_name })} htmlFor="er-name" required>
              <Input id="er-name" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" />
            </FormField>
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={erase.isPending}>
              {t("Cancel")}
            </Button>
            <Button type="submit" variant="destructive" loading={erase.isPending} disabled={!via || confirmName !== customer.display_name}>
              {t("Erase permanently")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NotesBlock({ notes }: { notes: string | null }) {
  if (!notes) return <span className="text-subtle">{t("No notes")}</span>;
  return <p className="whitespace-pre-wrap rounded-md border border-border bg-cream/30 px-2.5 py-2 text-[12.5px] text-foreground">{notes}</p>;
}
