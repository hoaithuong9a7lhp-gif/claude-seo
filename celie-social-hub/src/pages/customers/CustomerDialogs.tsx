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
import { CONSENT_CHANNEL_LABELS, CONSENT_SOURCE_LABELS, channelLabel, type CustomerDetail, type CustomerRow, type RevealedContact } from "./types";

/** Message for an API error, including validation lines. */
function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const lines = e.detailLines;
    return lines.length ? `${e.message} — ${lines.join("; ")}` : e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong";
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
    onError: (e) => notifyError(e, "Could not reveal contact details"),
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
            <DialogTitle>Reveal contact details</DialogTitle>
            <DialogDescription>
              Every reveal is written to the audit log with your name, the time and your reason. Details are shown on this screen only and are not stored in your browser.
            </DialogDescription>
          </DialogHeader>
          <FormField label="Reason" htmlFor="rv-reason" required hint="e.g. confirming tomorrow's booking by phone.">
            <Input id="rv-reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={200} required autoFocus />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={reveal.isPending} disabled={reason.trim().length < 3}>
              <ShieldAlert /> Reveal and log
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
        action === "withdraw" ? "Consent withdrawn" : action === "grant" ? "Consent recorded" : "Consent updated",
        action === "withdraw" ? "Scheduled marketing follow-ups were stopped." : undefined,
      );
      onOpenChange(false);
    },
    onError: (e) => setError(errorText(e)),
  });

  const title = action === "grant" ? "Record marketing consent" : action === "update" ? "Update consented channels" : "Withdraw marketing consent";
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
                ? `${customer.display_name} will receive no marketing contact on any channel. Open follow-up tasks are skipped. Service messages (e.g. booking confirmations) are still allowed.`
                : "Record only what the customer actually agreed to, and how. This is added to their consent history."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {needsChannels && (
              <FormField label="Channels the customer agreed to" required>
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
              <FormField label={action === "withdraw" ? "How they asked" : "How consent was given"} required>
                <SelectField value={source} onValueChange={(v) => setSource(v ?? "")} options={enumOptions(CONSENT_SOURCES, CONSENT_SOURCE_LABELS)} placeholder="Choose…" aria-label="Source" />
              </FormField>
              <FormField label="Evidence" htmlFor="cs-evidence" hint="Form ID, message date, card number…">
                <Input id="cs-evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={500} />
              </FormField>
            </FormGrid>
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={action === "withdraw" ? "destructive" : "default"} loading={save.isPending} disabled={!valid}>
              {action === "withdraw" ? "Withdraw consent" : "Save consent"}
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
      notifySuccess("Contact logged", "Any open follow-up task for this customer was marked done.");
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
            <DialogTitle>Log contact with {customer.display_name}</DialogTitle>
            <DialogDescription>Record a message or call you made yourself. The hub does not send anything; it only keeps the record.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <FormGrid cols={2}>
              <FormField label="Channel" required>
                <SelectField
                  value={channel}
                  onValueChange={(v) => setChannel(v ?? "")}
                  options={CONSENT_CHANNELS.map((c) => ({ value: c, label: `${channelLabel(c)}${customer.marketing_consent && customer.consent_channels.includes(c) ? " · consented" : ""}` }))}
                  placeholder="Choose…"
                  aria-label="Channel"
                />
              </FormField>
              <FormField label="Purpose" required>
                <SelectField
                  value={purpose}
                  onValueChange={(v) => setPurpose((v as "marketing" | "service") ?? "service")}
                  options={[
                    { value: "service", label: "Service (booking, reply, aftercare)" },
                    { value: "marketing", label: "Marketing (offer, news, invitation)" },
                  ]}
                  aria-label="Purpose"
                />
              </FormField>
              <FormField label="Next follow-up" htmlFor="lc-next" hint="Leave empty to clear the follow-up date.">
                <Input id="lc-next" type="datetime-local" value={nextFollowUp} min={toLocalInput(new Date().toISOString())} onChange={(e) => setNextFollowUp(e.target.value)} />
              </FormField>
              <FormField label="Lead status" hint={customer.lead_status === "new" ? "Moves to “contacted” if left unchanged." : undefined}>
                <SelectField value={leadStatus} onValueChange={setLeadStatus} options={enumOptions(LEAD_STATUSES)} emptyLabel="Keep as is" aria-label="Lead status" />
              </FormField>
            </FormGrid>
            {blocked && (
              <Notice tone="warning" title="No marketing consent on this channel">
                {customer.marketing_consent
                  ? `${customer.display_name} consented to ${customer.consent_channels.map(channelLabel).join(", ")} only.`
                  : `${customer.display_name} has not given marketing consent.`}{" "}
                Only a service message can be logged here.
              </Notice>
            )}
            {error && (
              <Notice tone="danger" title="Not logged">
                {error}
              </Notice>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!channel}>
              Log contact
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
  { value: "customer_request", label: "The customer asked to be erased" },
  { value: "staff_correction", label: "Entered in error" },
  { value: "retention_policy", label: "Retention period ended" },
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
            <DialogTitle>Erase {customer.display_name}</DialogTitle>
            <DialogDescription>Permanently removes this person's personal data. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-[13px]">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>Conversations are deleted and booking / enrollment notes are cleared.</li>
              <li>
                <span className="font-medium text-foreground">If no cashback was approved or paid</span>, the record is deleted entirely.
              </li>
              <li>
                <span className="font-medium text-foreground">If cashback was approved or paid</span>, the record is anonymised instead: name, contacts, notes, tags and consent
                history are wiped, and only the amounts are kept for accounting.
              </li>
              <li>A one-way hash of the erasure is logged so the request can be evidenced without keeping the data.</li>
            </ul>
            <Notice tone={hasFinancial ? "warning" : "info"}>
              {hasFinancial ? "This customer has approved or paid cashback, so the record will be anonymised." : "No approved or paid cashback was found, so the record should be deleted."}
            </Notice>
            <FormField label="Reason" required>
              <SelectField value={via} onValueChange={(v) => setVia(v ?? "")} options={ERASURE_REASONS} placeholder="Choose…" aria-label="Erasure reason" />
            </FormField>
            <FormField label={`Type “${customer.display_name}” to confirm`} htmlFor="er-name" required>
              <Input id="er-name" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" />
            </FormField>
            {error && <Notice tone="danger">{error}</Notice>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={erase.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={erase.isPending} disabled={!via || confirmName !== customer.display_name}>
              Erase permanently
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NotesBlock({ notes }: { notes: string | null }) {
  if (!notes) return <span className="text-subtle">No notes</span>;
  return <p className="whitespace-pre-wrap rounded-md border border-border bg-cream/30 px-2.5 py-2 text-[12.5px] text-foreground">{notes}</p>;
}
