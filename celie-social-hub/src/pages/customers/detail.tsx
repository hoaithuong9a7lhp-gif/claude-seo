import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarPlus, Eye, EyeOff, GitMerge, MessageSquareText, MoreHorizontal, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { humanize, t, tx } from "@/lib/i18n";
import { ConfirmDialog, DateText, EmptyState, KpiStrip, KpiTile, MoneyText, Mono, Notice, SectionHeading, StatusBadge } from "@/components/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { todayStudio } from "@/lib/dates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { formatVND } from "@/lib/format";
import { CustomerFormDialog, DuplicateList } from "./CustomerFormDialog";
import { ConsentDialog, EraseDialog, LogContactDialog, NotesBlock, RevealContactDialog, type ConsentAction } from "./CustomerDialogs";
import {
  ACQUISITION_LABELS,
  CONSENT_SOURCE_LABELS,
  DATA_SOURCE_LABELS,
  channelLabel,
  languageLabel,
  stayState,
  stayWindow,
  type CustomerDetail,
  type DuplicateMatch,
  type RevealedContact,
} from "./types";

export default function CustomerDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const detail = useQuery({ queryKey: ["customer", id], queryFn: () => apiGet<CustomerDetail>(`/customers/${id}`) });
  const [revealed, setRevealed] = useState<RevealedContact | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [consentAction, setConsentAction] = useState<ConsentAction | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [merging, setMerging] = useState<DuplicateMatch | null>(null);

  // Never carry revealed details over to another record.
  useEffect(() => setRevealed(null), [id]);

  const merge = useMutation({
    mutationFn: (dup: DuplicateMatch) => apiPost(`/customers/${id}/merge`, { duplicate_id: dup.id }),
    onSuccess: (_r, dup) => {
      setRevealed(null);
      void qc.invalidateQueries({ queryKey: ["customer", id] });
      void qc.invalidateQueries({ queryKey: ["/customers"] });
      notifySuccess(t("Records merged"), t("{name}'s history now belongs to this record.", { name: dup.display_name }));
    },
    onError: (e) => notifyError(e, t("Could not merge")),
  });

  if (detail.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-9 w-80" />
        <Skeleton className="h-20" />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Skeleton className="h-[420px]" />
          <Skeleton className="h-[420px]" />
        </div>
      </div>
    );
  }
  if (detail.error || !detail.data) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <EmptyState
        className="py-24"
        title={notFound ? t("Customer not found") : t("This customer could not be loaded")}
        description={notFound ? t("The record may have been merged or erased.") : detail.error instanceof Error ? detail.error.message : undefined}
        action={
          <Button asChild variant="outline">
            <Link to="/customers/local">{t("Back to customers")}</Link>
          </Button>
        }
      />
    );
  }

  const c = detail.data;
  const perms = c.permissions;
  const erased = c.referral_code.startsWith("ERASED-");
  const intl = c.customer_type === "international";
  const listPath = intl ? "/customers/international" : "/customers/local";
  const stay = stayWindow(c.stay_start, c.stay_end);
  const stayNow = stayState(c.stay_start, c.stay_end, todayStudio());
  const followUpDue = !!c.next_follow_up_at && new Date(c.next_follow_up_at) <= new Date();
  const prefs = c.preferences ?? {};

  return (
    <>
      <div className="mb-4">
        <Link to={listPath} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> {intl ? t("International CRM") : t("Local CRM")}
        </Link>
      </div>

      <header className="mb-5 flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className="eyebrow">{intl ? t("International customer") : t("Local customer")}</span>
            <StatusBadge status={c.lead_status} />
            {c.marketing_consent ? <Badge tone="success">{t("Marketing consent")}</Badge> : <Badge tone="muted">{t("Service messages only")}</Badge>}
            {followUpDue && !erased && <Badge tone="warning">{t("Follow-up due")}</Badge>}
          </div>
          <h1 className="display text-[28px] font-medium leading-tight text-foreground sm:text-[32px]">{c.display_name}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {tx("Referral code {code} · added {date}", {
              code: <Mono className="text-foreground">{c.referral_code}</Mono>,
              date: <DateText value={c.created_at} withTime={false} />,
            })}
            {c.referred_by && (
              <>
                {" · "}
                {tx("referred by {name}", {
                  name: (
                    <Link to={`/customers/${c.referred_by.id}`} className="text-cherry hover:underline">
                      {c.referred_by.display_name}
                    </Link>
                  ),
                })}
              </>
            )}
          </p>
        </div>
        {!erased && (
          <div className="flex flex-wrap items-center gap-2">
            {perms.can_edit && (
              <Button variant="outline" onClick={() => setLogOpen(true)}>
                <MessageSquareText /> {t("Log contact")}
              </Button>
            )}
            {can("bookings:write") && (
              <Button variant="outline" asChild>
                <Link to={`/bookings?view=all&new=1&customer_id=${encodeURIComponent(c.id)}`}>
                  <CalendarPlus /> {t("New booking")}
                </Link>
              </Button>
            )}
            {perms.can_edit && (
              <Button onClick={() => setEditOpen(true)}>
                <Pencil /> {t("Edit")}
              </Button>
            )}
            {perms.can_delete && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={t("More actions")}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(c.referral_code).then(() => notifySuccess(t("Referral code copied")))}>{t("Copy referral code")}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={() => setEraseOpen(true)}>
                    <Trash2 /> {t("Erase personal data…")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </header>

      {erased && (
        <Notice tone="warning" title={t("Anonymised record")} className="mb-4">
          {t("This customer's personal data was erased on request. The record remains only so approved or paid cashback amounts stay in the accounts. It cannot be edited.")}
        </Notice>
      )}

      <KpiStrip className="mb-6 sm:grid-cols-4 lg:grid-cols-4">
        <KpiTile label={t("Completed visits")} value={c.stats.completed_bookings} />
        <KpiTile label={t("Total spent")} value={<span title={formatVND(c.stats.total_spent)}>{formatVND(c.stats.total_spent)}</span>} hint={t("Final or quoted price of completed visits")} />
        <KpiTile label={t("Upcoming bookings")} value={c.stats.upcoming_bookings} />
        <KpiTile label={t("Referrals made")} value={c.stats.referrals_made} />
      </KpiStrip>

      {c.possible_duplicates.length > 0 && !erased && (
        <section className="mb-6">
          <Notice tone="warning" title={t("Possible duplicate records")} className="mb-2">
            {t(
              "These records share a phone, email, social handle or name with {name}. Merge only when you are sure they are the same person: history moves here and the other record is deleted.",
              { name: c.display_name },
            )}
          </Notice>
          <DuplicateList
            items={c.possible_duplicates}
            action={(d) =>
              perms.can_edit && perms.can_delete ? (
                <Button size="sm" variant="outline" onClick={() => setMerging(d)}>
                  <GitMerge /> {t("Merge into this record")}
                </Button>
              ) : null
            }
          />
        </section>
      )}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          <section>
            <SectionHeading
              index="01"
              title={t("Bookings")}
              action={
                can("bookings:read") ? (
                  <Link to={`/bookings?view=all&customer_id=${encodeURIComponent(c.id)}`} className="text-xs text-cherry hover:underline">
                    {t("View in bookings")}
                  </Link>
                ) : undefined
              }
            />
            {c.bookings.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">{t("No bookings yet.")}</p>
            ) : (
              <MiniTable
                head={[t("When"), t("Service"), t("Status"), t("Price")]}
                rows={c.bookings.map((b) => [
                  <DateText key="d" value={b.scheduled_at} />,
                  <span key="s" className="flex items-center gap-1.5">
                    {b.service_name}
                    {b.campaign_enrollment_id && <Badge tone="info">{t("Campaign")}</Badge>}
                  </span>,
                  <StatusBadge key="st" status={b.status} />,
                  <MoneyText key="p" value={b.price_final ?? b.price_quoted} className={b.price_final == null ? "text-muted-foreground" : undefined} />,
                ])}
                align={["left", "left", "left", "right"]}
              />
            )}
          </section>

          <section>
            <SectionHeading index="02" title={t("Campaign enrollments")} />
            {c.enrollments.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">{t("Not enrolled in any campaign.")}</p>
            ) : (
              <MiniTable
                head={[t("Campaign"), t("Slot"), t("Status"), t("Service"), t("Cashback"), t("Payout")]}
                rows={c.enrollments.map((e) => [
                  <Link key="c" to={`/campaigns/${e.campaign_id}`} className="font-medium text-foreground hover:text-cherry hover:underline">
                    {e.campaign_name}
                  </Link>,
                  <span key="sl" className="num">
                    {e.slot_number ?? "—"}
                  </span>,
                  <StatusBadge key="st" status={e.status} />,
                  <MoneyText key="sv" value={e.service_value} />,
                  <MoneyText key="cb" value={e.cashback_amount} />,
                  e.payout_status ? <StatusBadge key="po" status={e.payout_status} /> : <span key="po" className="text-subtle">—</span>,
                ])}
                align={["left", "right", "left", "right", "right", "left"]}
              />
            )}
          </section>

          <section>
            <SectionHeading index="03" title={t("Referrals made")} />
            {c.referrals.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">
                {tx("No referrals yet. Their code is {code}.", { code: <Mono className="text-foreground">{c.referral_code}</Mono> })}
              </p>
            ) : (
              <MiniTable
                head={[t("Friend"), t("Campaign"), t("Status"), t("Date")]}
                rows={c.referrals.map((r) => [
                  <Link key="n" to={`/customers/${r.referred_customer_id}`} className="font-medium text-foreground hover:text-cherry hover:underline">
                    {r.referred_name}
                  </Link>,
                  r.campaign_id ? (
                    <Link key="c" to={`/campaigns/${r.campaign_id}`} className="hover:underline">
                      {r.campaign_name}
                    </Link>
                  ) : (
                    <span key="c" className="text-subtle">
                      —
                    </span>
                  ),
                  <StatusBadge key="s" status={r.status} />,
                  <DateText key="d" value={r.created_at} withTime={false} />,
                ])}
              />
            )}
          </section>

          <section>
            <SectionHeading index="04" title={t("Conversations")} />
            {c.inquiries.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">{t("No conversations linked to this customer.")}</p>
            ) : (
              <MiniTable
                head={[t("Subject"), t("Channel"), t("Status"), t("Last message")]}
                rows={c.inquiries.map((q) => [
                  <Link key="s" to={`/community?status=all&id=${encodeURIComponent(q.id)}`} className="font-medium text-foreground hover:text-cherry hover:underline">
                    {q.subject || t("(no subject)")}
                  </Link>,
                  humanize(q.channel),
                  <StatusBadge key="st" status={q.status} />,
                  <DateText key="d" value={q.last_message_at} relative />,
                ])}
              />
            )}
          </section>
        </div>

        <aside className="space-y-8">
          <section>
            <SectionHeading
              title={t("Contact")}
              action={
                !erased && perms.can_reveal_contact ? (
                  revealed ? (
                    <Button size="sm" variant="ghost" onClick={() => setRevealed(null)}>
                      <EyeOff /> {t("Hide")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setRevealOpen(true)} disabled={!c.has_phone && !c.has_email && !c.has_zalo}>
                      <Eye /> {t("Reveal contact")}
                    </Button>
                  )
                ) : undefined
              }
            />
            <dl className="space-y-1.5 text-[13px]">
              <Field label={t("Phone")}>{revealed ? (revealed.phone ?? "—") : (c.phone_hint ?? "—")}</Field>
              <Field label={t("Email")}>{revealed ? (revealed.email ?? "—") : (c.email_hint ?? "—")}</Field>
              <Field label={t("Zalo")}>{revealed ? (revealed.zalo ?? "—") : c.has_zalo ? t("•••• on file") : "—"}</Field>
              <Field label={t("Social")}>{c.social_handle ?? "—"}</Field>
            </dl>
            {revealed ? (
              <p className="mt-2 text-[11.5px] text-warning">{t("Revealed for this view only. The reveal was recorded in the audit log.")}</p>
            ) : perms.can_reveal_contact ? (
              <p className="mt-2 text-[11.5px] text-muted-foreground">{t("Masked. Revealing asks for a reason and is audited.")}</p>
            ) : (
              <p className="mt-2 text-[11.5px] text-muted-foreground">{t("Masked. Your role cannot reveal contact details.")}</p>
            )}
          </section>

          <section>
            <SectionHeading
              title={t("Marketing consent")}
              action={
                !erased && perms.can_edit ? (
                  <div className="flex gap-1">
                    {c.marketing_consent ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setConsentAction("update")}>
                          {t("Update")}
                        </Button>
                        <Button size="sm" variant="ghost" className="text-danger" onClick={() => setConsentAction("withdraw")}>
                          {t("Withdraw")}
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConsentAction("grant")}>
                        <ShieldCheck /> {t("Record consent")}
                      </Button>
                    )}
                  </div>
                ) : undefined
              }
            />
            {c.marketing_consent ? (
              <div className="space-y-1.5 text-[13px]">
                <div className="flex flex-wrap gap-1">
                  {c.consent_channels.map((ch) => (
                    <Badge key={ch} tone="success">
                      {channelLabel(ch)}
                    </Badge>
                  ))}
                </div>
                <p className="text-[11.5px] text-muted-foreground">
                  {tx("Updated {date}. Contact is one-to-one, by a person, on these channels only.", { date: <DateText value={c.consent_updated_at} /> })}
                </p>
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">{t("No marketing consent. Only service messages (booking confirmations, replies, aftercare) are allowed.")}</p>
            )}
            <ConsentTimeline events={c.consent_events} />
          </section>

          <section>
            <SectionHeading title={t("Customer profile")} />
            <dl className="space-y-1.5 text-[13px]">
              <Field label={t("Language")}>{languageLabel(c.preferred_language)}</Field>
              <Field label={intl ? t("Staying near") : t("Area")}>{c.self_reported_area ?? "—"}</Field>
              {intl && <Field label={t("Country")}>{c.country ?? "—"}</Field>}
              {intl && (
                <Field label={t("Stay")}>
                  {stay ?? "—"}
                  {stayNow === "in_town" && (
                    <Badge tone="success" className="ml-1.5">
                      {t("In town")}
                    </Badge>
                  )}
                  {stayNow === "left" && (
                    <Badge tone="muted" className="ml-1.5">
                      {t("Left")}
                    </Badge>
                  )}
                </Field>
              )}
              <Field label={t("Found us via")}>
                {ACQUISITION_LABELS[c.acquisition_source] ?? humanize(c.acquisition_source)}
                {c.acquisition_detail && <span className="text-muted-foreground"> · {c.acquisition_detail}</span>}
              </Field>
              <Field label={t("Record from")}>{DATA_SOURCE_LABELS[c.data_source] ?? humanize(c.data_source)}</Field>
              <Field label={t("Next follow-up")}>
                <DateText value={c.next_follow_up_at} className={followUpDue ? "font-medium text-warning" : undefined} />
              </Field>
              <Field label={t("Last contact")}>
                <DateText value={c.last_contacted_at} />
              </Field>
              {Array.isArray(prefs.styles) && prefs.styles.length > 0 && <Field label={t("Styles")}>{(prefs.styles as string[]).join(", ")}</Field>}
              {Array.isArray(prefs.colors) && prefs.colors.length > 0 && <Field label={t("Colours")}>{(prefs.colors as string[]).join(", ")}</Field>}
              {typeof prefs.preferred_technician === "string" && <Field label={t("Technician")}>{prefs.preferred_technician}</Field>}
            </dl>
            {c.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {c.tags.map((tag) => (
                  <Badge key={tag} tone="neutral">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
            <div className="mt-3">
              <div className="mb-1 text-[11.5px] font-medium text-muted-foreground">{t("Private notes")}</div>
              <NotesBlock notes={c.notes} />
            </div>
            <p className="mt-3 text-[11px] text-subtle">
              {tx("ID {id} · updated {date}", { id: <Mono>{c.id}</Mono>, date: <DateText value={c.updated_at} relative /> })}
            </p>
          </section>
        </aside>
      </div>

      {!erased && (
        <>
          <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} customerType={c.customer_type} customer={c} />
          <RevealContactDialog open={revealOpen} onOpenChange={setRevealOpen} customer={c} onRevealed={setRevealed} />
          <LogContactDialog open={logOpen} onOpenChange={setLogOpen} customer={c} />
          {consentAction && <ConsentDialog open={!!consentAction} onOpenChange={(o) => !o && setConsentAction(null)} customer={c} action={consentAction} />}
          <EraseDialog
            open={eraseOpen}
            onOpenChange={setEraseOpen}
            customer={c}
            onErased={(mode) => {
              void qc.invalidateQueries({ queryKey: ["/customers"] });
              setRevealed(null);
              if (mode === "deleted") {
                notifySuccess(t("Customer erased"), t("The record and its conversations were deleted."));
                qc.removeQueries({ queryKey: ["customer", id] });
                navigate(listPath, { replace: true });
              } else {
                notifySuccess(t("Customer anonymised"), t("Personal data was removed; cashback amounts are kept for accounting."));
                void qc.invalidateQueries({ queryKey: ["customer", id] });
              }
            }}
          />
          <ConfirmDialog
            open={!!merging}
            onOpenChange={(o) => !o && setMerging(null)}
            title={merging ? t("Merge {duplicate} into {kept}?", { duplicate: merging.display_name, kept: c.display_name }) : t("Merge")}
            description={t(
              "Bookings, consent history, enrollments, referrals and conversations move to this record; empty fields are filled from the duplicate; the duplicate is deleted. The most recent consent decision wins. This cannot be undone.",
            )}
            confirmLabel={t("Merge records")}
            destructive
            onConfirm={async () => {
              if (merging) await merge.mutateAsync(merging);
            }}
          />
        </>
      )}
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  );
}

function MiniTable({ head, rows, align }: { head: string[]; rows: ReactNode[][]; align?: ("left" | "right")[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-border bg-surface">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-border bg-cream/40 text-left text-[11.5px] text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} className={cn("px-3 py-1.5 font-medium", align?.[i] === "right" && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((cell, ci) => (
                <td key={ci} className={cn("px-3 py-1.5 align-middle", align?.[ci] === "right" && "text-right")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConsentTimeline({ events }: { events: CustomerDetail["consent_events"] }) {
  if (!events.length) return <p className="mt-3 text-[11.5px] text-subtle">{t("No consent history recorded.")}</p>;
  return (
    <ol className="mt-3 space-y-2 border-l border-border pl-3">
      {events.map((e) => (
        <li key={e.id} className="relative text-[12px]">
          <span
            className={cn(
              "absolute -left-[16.5px] top-1.5 size-2 rounded-full border border-surface",
              e.action === "withdrawn" ? "bg-danger" : e.action === "granted" ? "bg-success" : "bg-info",
            )}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={e.action} />
            <DateText value={e.created_at} className="text-muted-foreground" />
          </div>
          <div className="mt-0.5 text-muted-foreground">
            {e.channels.length ? e.channels.map(channelLabel).join(", ") : t("All channels")} · {CONSENT_SOURCE_LABELS[e.source] ?? humanize(e.source)}
            {e.recorded_by_name && <> · {t("by {name}", { name: e.recorded_by_name })}</>}
          </div>
          {e.evidence && <div className="mt-0.5 text-subtle">{t("Evidence: {evidence}", { evidence: e.evidence })}</div>}
        </li>
      ))}
    </ol>
  );
}
