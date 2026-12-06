import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Eye, Handshake, MoreHorizontal, Pencil } from "lucide-react";
import { type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, humanize, t, tn, tx } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/data/StatusBadge";
import { Notice } from "@/components/data/Notice";
import { FormField } from "@/components/data/FormField";
import { DateText, Mono } from "@/components/data/Text";
import { SectionHeading } from "@/components/data/PageHeader";
import { apiGet, apiPost } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { CollaborationFormDialog } from "./CollaborationFormDialog";
import { useCollaborationActions } from "./CollaborationDialogs";
import { PLATFORM_NAMES, REVIEW_TRANSITIONS, VERIFICATION_STATE_LABELS, deliverablesSummary, type Creator, type CreatorDetail } from "./types";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || <span className="text-subtle">—</span>}</dd>
    </div>
  );
}

export function CreatorSheet({ creatorId, onOpenChange, onEdit }: { creatorId: string | null; onOpenChange: (o: boolean) => void; onEdit: (c: Creator) => void }) {
  const qc = useQueryClient();
  const [review, setReview] = useState<{ to: string; label: string; destructive?: boolean } | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [collabFor, setCollabFor] = useState<Creator | null>(null);
  const actions = useCollaborationActions();

  const { data: c, isLoading } = useQuery({
    queryKey: ["creator", creatorId],
    queryFn: () => apiGet<CreatorDetail>(`/creators/${creatorId}`),
    enabled: !!creatorId,
  });

  const reviewMoves = c?.permissions.can_review ? (REVIEW_TRANSITIONS[c.status] ?? []) : [];
  const canCollaborate = !!c?.permissions.can_edit && ["approved", "active"].includes(c.status) && c.disclosure_agreed;

  return (
    <>
      <Sheet open={!!creatorId} onOpenChange={onOpenChange}>
        <SheetContent side="right" width="lg">
          {isLoading || !c ? (
            <div className="space-y-3 p-5">
              <SheetTitle className="sr-only">{t("Loading creator")}</SheetTitle>
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-72" />
              <Skeleton className="mt-6 h-64" />
            </div>
          ) : (
            <>
              <SheetHeader>
                <SheetTitle className="truncate">{c.display_name}</SheetTitle>
                <SheetDescription>
                  {PLATFORM_NAMES[c.primary_platform] ?? c.primary_platform} · @{c.handle}
                </SheetDescription>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={c.status} />
                  {c.disclosure_agreed ? <Badge tone="success">{t("Disclosure agreed")}</Badge> : <Badge tone="warning">{t("No disclosure agreement")}</Badge>}
                </div>
                {reviewMoves.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {reviewMoves.map((m) => {
                      const needsDisclosure = (m.to === "approved" || m.to === "active") && !c.disclosure_agreed;
                      return (
                        <Button
                          key={m.to}
                          size="sm"
                          variant={m.to === "approved" ? "default" : m.destructive ? "outline" : "outline"}
                          disabled={needsDisclosure}
                          title={needsDisclosure ? t("The creator must agree to sponsorship disclosure first") : undefined}
                          onClick={() => setReview(m)}
                        >
                          {m.label}
                        </Button>
                      );
                    })}
                  </div>
                )}
              </SheetHeader>
              <SheetBody>
                <dl className="divide-y divide-border">
                  <Row label={t("Profile")}>
                    {c.profile_url ? (
                      <a href={c.profile_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-cherry hover:underline">
                        {c.profile_url.replace(/^https?:\/\//, "")}
                        <ExternalLink className="size-3" />
                      </a>
                    ) : null}
                  </Row>
                  <Row label={t("Followers")}>
                    {c.follower_count !== null ? (
                      <span>
                        <span className="num">{formatNumber(c.follower_count)}</span>{" "}
                        <span className="text-xs text-muted-foreground">({humanize(c.follower_count_source)})</span>
                      </span>
                    ) : null}
                  </Row>
                  <Row label={t("Audience area")}>{c.audience_area}</Row>
                  <Row label={t("Languages")}>{c.languages.map((l) => LANGUAGE_LABELS[l as CustomerLanguage] ?? l).join(", ")}</Row>
                  <Row label={t("Niches")}>
                    {c.niches.length ? (
                      <span className="flex flex-wrap gap-1">
                        {c.niches.map((n) => (
                          <Badge key={n} tone="muted">
                            {n}
                          </Badge>
                        ))}
                      </span>
                    ) : null}
                  </Row>
                  <Row label={t("Contact")}>
                    {c.has_contact || c.has_payout_details ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <Mono>{c.contact_hint ?? t("hidden")}</Mono>
                        {c.permissions.can_reveal_contact && (
                          <Button variant="link" size="sm" className="text-xs" onClick={() => setRevealOpen(true)}>
                            <Eye /> {t("Reveal")}
                          </Button>
                        )}
                      </span>
                    ) : null}
                  </Row>
                  <Row label={t("Disclosure agreed")}>{c.disclosure_agreed_at ? <DateText value={c.disclosure_agreed_at} /> : null}</Row>
                  <Row label={t("Application notes")}>{c.application_notes ? <span className="whitespace-pre-wrap">{c.application_notes}</span> : null}</Row>
                  <Row label={t("Review")}>
                    {c.reviewed_at ? (
                      <span>
                        {c.reviewed_by_name ?? "—"} · <DateText value={c.reviewed_at} />
                        {c.review_notes && <span className="mt-1 block whitespace-pre-wrap text-muted-foreground">{c.review_notes}</span>}
                      </span>
                    ) : null}
                  </Row>
                  <Row label={t("Added")}>
                    <DateText value={c.created_at} />
                  </Row>
                </dl>

                <SectionHeading
                  title={t("Collaborations ({n})", { n: c.collaborations.length })}
                  className="mt-6"
                  action={
                    c.permissions.can_edit ? (
                      <Button size="sm" variant="outline" disabled={!canCollaborate} title={canCollaborate ? undefined : t("Only approved creators who agreed to disclosure")} onClick={() => setCollabFor(c)}>
                        <Handshake /> {t("New collaboration")}
                      </Button>
                    ) : undefined
                  }
                />
                {c.collaborations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("No collaborations yet.")}</p>
                ) : (
                  <ul className="space-y-2">
                    {c.collaborations.map((col) => {
                      const items = actions.menuItems({ ...col, creator_name: c.display_name });
                      return (
                        <li key={col.id} className="rounded-md border border-border p-3 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge status={col.status} />
                                {col.verification_state !== "closed" && col.verification_state !== "not_started" && (
                                  <StatusBadge status={col.verification_state} label={VERIFICATION_STATE_LABELS[col.verification_state]} />
                                )}
                                <span className="text-xs text-muted-foreground">{col.campaign_name ?? t("No campaign")}</span>
                              </div>
                              <p className="mt-1">{deliverablesSummary(col.agreed_deliverables)}</p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {col.verification_due_at && col.verification_state !== "closed" ? (
                                  tx("Verify by {date}", { date: <DateText value={col.verification_due_at} /> })
                                ) : col.verified_at ? (
                                  col.status === "verified" ? (
                                    tx("Verified by {name} · {date}", { name: col.verified_by_name ?? "—", date: <DateText value={col.verified_at} /> })
                                  ) : (
                                    tx("Reviewed by {name} · {date}", { name: col.verified_by_name ?? "—", date: <DateText value={col.verified_at} /> })
                                  )
                                ) : (
                                  tx("Agreed {date}", { date: <DateText value={col.agreed_at ?? col.created_at} withTime={false} /> })
                                )}
                                {col.deliverable_links?.length ? ` · ${tn(col.deliverable_links.length, "{n} link", "{n} links")}` : ""}
                              </p>
                              {col.verification_notes && <p className="mt-1 text-xs text-muted-foreground">{t("Note: {note}", { note: col.verification_notes })}</p>}
                            </div>
                            {items && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={t("Collaboration actions")}>
                                    <MoreHorizontal />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent>{items}</DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SheetBody>
              {c.permissions.can_edit && (
                <SheetFooter>
                  <Button variant="outline" onClick={() => onEdit(c)}>
                    <Pencil /> {t("Edit creator")}
                  </Button>
                </SheetFooter>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      {c && (
        <>
          <ReviewDialog
            creator={c}
            move={review}
            onOpenChange={(o) => !o && setReview(null)}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: ["creator", c.id] });
              void qc.invalidateQueries({ queryKey: ["/creators"] });
            }}
          />
          <RevealContactDialog creator={c} open={revealOpen} onOpenChange={setRevealOpen} />
        </>
      )}
      <CollaborationFormDialog creator={collabFor} onOpenChange={(o) => !o && setCollabFor(null)} />
      {actions.dialogs}
    </>
  );
}

/** Toast after a review move; English keeps the original "Creator <status>" wording. */
function reviewDoneMessage(status: string): string {
  const messages: Record<string, string> = {
    reviewing: t("Creator in review"),
    approved: t("Creator approved"),
    rejected: t("Creator rejected"),
    active: t("Creator active"),
    paused: t("Creator paused"),
    ended: t("Creator ended"),
  };
  return messages[status] ?? t("Creator updated");
}

function ReviewDialog({
  creator,
  move,
  onOpenChange,
  onDone,
}: {
  creator: Creator;
  move: { to: string; label: string; destructive?: boolean } | null;
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
}) {
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (move) setNotes("");
  }, [move]);
  const requiresNotes = move?.to === "rejected";
  const save = useMutation({
    mutationFn: () => apiPost<Creator>(`/creators/${creator.id}/review`, { status: move!.to, notes: notes.trim() || null }),
    onSuccess: (r) => {
      onDone();
      notifySuccess(reviewDoneMessage(r.status));
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not update the creator")),
  });
  return (
    <Dialog open={!!move} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {move?.label} {creator.display_name}
          </DialogTitle>
          <DialogDescription>
            {move?.to === "approved"
              ? t("Approve on merit: audience fit, content quality and the disclosure agreement. Approval never depends on reviews or ratings.")
              : move?.to === "rejected"
                ? t("The reason is kept with the application and in the audit log.")
                : t("The change is recorded in the audit log.")}
          </DialogDescription>
        </DialogHeader>
        <FormField label={t("Notes")} htmlFor="rv-notes" required={requiresNotes} hint={requiresNotes ? t("Required for a rejection.") : t("Optional.")}>
          <Textarea id="rv-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button variant={move?.destructive ? "destructive" : "default"} disabled={requiresNotes && !notes.trim()} loading={save.isPending} onClick={() => save.mutate()}>
            {move?.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RevealContactDialog({ creator, open, onOpenChange }: { creator: Creator; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<{ contact: string | null; payout_details: string | null } | null>(null);
  useEffect(() => {
    if (open) {
      setReason("");
      setResult(null);
    }
  }, [open]);
  const reveal = useMutation({
    mutationFn: () => apiPost<{ contact: string | null; payout_details: string | null }>(`/creators/${creator.id}/reveal-contact`, { reason: reason.trim() }),
    onSuccess: setResult,
    onError: (e) => notifyError(e, t("Could not reveal the contact")),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("Reveal contact details")}</DialogTitle>
          <DialogDescription>{t("Contact details are encrypted. Each reveal is written to the audit log with your reason.")}</DialogDescription>
        </DialogHeader>
        {result ? (
          <dl className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{t("Contact")}</dt>
              <dd>{result.contact ? <Mono className="text-sm text-foreground">{result.contact}</Mono> : <span className="text-subtle">{t("None on file")}</span>}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("Payout details")}</dt>
              <dd>
                {result.payout_details ? (
                  <Mono className="text-sm text-foreground">{result.payout_details}</Mono>
                ) : (
                  <span className="text-subtle">{creator.has_payout_details ? t("Visible only to people who record payments") : t("None on file")}</span>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <>
            <FormField label={t("Reason")} htmlFor="rc-reason" required hint={t("e.g. confirming the collaboration schedule")}>
              <Input id="rc-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            </FormField>
            <Notice tone="policy">{t("Use these details only for one-to-one coordination the creator agreed to. Never for bulk or unsolicited messages.")}</Notice>
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Close")}
          </Button>
          {!result && (
            <Button disabled={reason.trim().length < 3} loading={reveal.isPending} onClick={() => reveal.mutate()}>
              {t("Reveal")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
