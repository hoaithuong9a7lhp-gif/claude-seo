import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { DELIVERABLE_TYPES, type DeliverableType } from "@shared/constants";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { DateText } from "@/components/data/Text";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { apiPost, isApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, fromLocalInput, toLocalInput } from "@/lib/dates";
import { t, tx } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { DELIVERABLE_LABELS, deliverablesSummary, type Collaboration, type DeliverableLink } from "./types";

type Action = "service" | "deliverables" | "verify" | "reopen" | "cancel";

const DELIVERABLE_OPTIONS = DELIVERABLE_TYPES.map((type) => ({ value: type, label: DELIVERABLE_LABELS[type] }));

function useInvalidateCollaborations() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["/collaborations"] });
    void qc.invalidateQueries({ queryKey: ["creator"] });
    void qc.invalidateQueries({ queryKey: ["/creators"] });
    void qc.invalidateQueries({ queryKey: ["/campaigns"] });
  };
}

function errorText(e: unknown): string | null {
  if (isApiError(e) && [400, 409, 422].includes(e.status)) return [e.message, ...e.detailLines].join(" — ");
  return null;
}

/** Which actions the current user may take on a collaboration in its current status. */
export function useCollaborationPermissions() {
  const { can } = useAuth();
  return (c: Collaboration) => ({
    service: can("creators:write") && c.status === "agreed",
    deliverables: can("creators:write") && (c.status === "service_completed" || c.status === "submitted"),
    verify: can("campaigns:verify") && c.status === "submitted",
    reopen: can("campaigns:verify") && c.status === "rejected",
    cancel: can("creators:write") && !["verified", "cancelled"].includes(c.status),
  });
}

/**
 * Holds the collaboration action dialogs. `open(action, collab)` shows one; `menuItems(collab)`
 * renders the matching dropdown items.
 */
export function useCollaborationActions() {
  const allowed = useCollaborationPermissions();
  const [state, setState] = useState<{ action: Action; collab: Collaboration } | null>(null);
  const close = (o: boolean) => !o && setState(null);
  const invalidate = useInvalidateCollaborations();

  const simple = useMutation({
    mutationFn: ({ action, id }: { action: "reopen" | "cancel"; id: string }) => apiPost<Collaboration>(`/collaborations/${id}/${action}`),
    onSuccess: (_r, v) => {
      invalidate();
      notifySuccess(v.action === "reopen" ? t("Collaboration reopened") : t("Collaboration cancelled"), v.action === "reopen" ? t("It is back in review with its submitted links.") : undefined);
    },
  });

  const open = (action: Action, collab: Collaboration) => setState({ action, collab });

  const menuItems = (c: Collaboration): ReactNode => {
    const a = allowed(c);
    if (!a.service && !a.deliverables && !a.verify && !a.reopen && !a.cancel) return null;
    return (
      <>
        {a.service && <DropdownMenuItem onSelect={() => open("service", c)}>{t("Service completed…")}</DropdownMenuItem>}
        {a.deliverables && <DropdownMenuItem onSelect={() => open("deliverables", c)}>{c.status === "submitted" ? t("Update deliverable links…") : t("Record deliverable links…")}</DropdownMenuItem>}
        {a.verify && <DropdownMenuItem onSelect={() => open("verify", c)}>{t("Verify or reject…")}</DropdownMenuItem>}
        {a.reopen && <DropdownMenuItem onSelect={() => open("reopen", c)}>{t("Reopen for review…")}</DropdownMenuItem>}
        {a.cancel && (
          <>
            {(a.service || a.deliverables || a.verify || a.reopen) && <DropdownMenuSeparator />}
            <DropdownMenuItem destructive onSelect={() => open("cancel", c)}>
              {t("Cancel collaboration…")}
            </DropdownMenuItem>
          </>
        )}
      </>
    );
  };

  const dialogs = (
    <>
      <ServiceCompletedDialog collab={state?.action === "service" ? state.collab : null} onOpenChange={close} onDone={invalidate} />
      <DeliverablesDialog collab={state?.action === "deliverables" ? state.collab : null} onOpenChange={close} onDone={invalidate} />
      <VerifyCollaborationDialog collab={state?.action === "verify" ? state.collab : null} onOpenChange={close} onDone={invalidate} />
      <ConfirmDialog
        open={state?.action === "reopen" || state?.action === "cancel"}
        onOpenChange={close}
        title={state?.action === "reopen" ? t("Reopen this collaboration?") : t("Cancel this collaboration?")}
        description={
          state?.action === "reopen"
            ? t("It returns to “submitted” so a reviewer can check the links again (e.g. after the creator added a missing disclosure).")
            : t("The agreed deliverables are no longer expected. Verified collaborations cannot be cancelled.")
        }
        confirmLabel={state?.action === "reopen" ? t("Reopen") : t("Cancel collaboration")}
        destructive={state?.action === "cancel"}
        onConfirm={async () => {
          if (!state || (state.action !== "reopen" && state.action !== "cancel")) return;
          try {
            await simple.mutateAsync({ action: state.action, id: state.collab.id });
          } catch (e) {
            notifyError(e, t("Could not update the collaboration"));
            throw e;
          }
        }}
      />
    </>
  );

  return { open, menuItems, dialogs, allowed };
}

function ServiceCompletedDialog({ collab, onOpenChange, onDone }: { collab: Collaboration | null; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (collab) {
      setDate(toLocalInput(new Date().toISOString()));
      setError(null);
    }
  }, [collab]);
  const save = useMutation({
    mutationFn: () => apiPost<Collaboration>(`/collaborations/${collab!.id}/service-completed`, { service_date: fromLocalInput(date) }),
    onSuccess: (r) => {
      onDone();
      notifySuccess(t("Service recorded"), r.verification_due_at ? t("Deliverables are due for verification by {date}.", { date: formatDate(r.verification_due_at) }) : undefined);
      onOpenChange(false);
    },
    onError: (e) => {
      const msg = errorText(e);
      if (msg) setError(msg);
      else notifyError(e, t("Could not record the service"));
    },
  });
  return (
    <Dialog open={!!collab} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("Service completed")}</DialogTitle>
          <DialogDescription>
            {collab?.creator_name ? `${collab.creator_name} · ` : ""}
            {deliverablesSummary(collab?.agreed_deliverables)}. {t("The verification window starts at the service date (7 days unless the campaign says otherwise).")}
          </DialogDescription>
        </DialogHeader>
        <FormField label={t("Service date")} htmlFor="sc-date" required hint={t("Studio time (UTC+7).")}>
          <Input id="sc-date" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required />
        </FormField>
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button disabled={!date} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Record service")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface LinkRow {
  url: string;
  type: DeliverableType;
  posted_at: string;
}

function initialLinks(c: Collaboration): LinkRow[] {
  if (c.deliverable_links?.length) return c.deliverable_links.map((l) => ({ url: l.url, type: l.type, posted_at: toLocalInput(l.posted_at ?? null) }));
  const rows: LinkRow[] = [];
  for (const d of c.agreed_deliverables ?? []) for (let i = 0; i < Math.max(1, d.quantity); i++) rows.push({ url: "", type: d.type, posted_at: "" });
  return rows.length ? rows : [{ url: "", type: "instagram_post", posted_at: "" }];
}

const isHttpUrl = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s.trim());

function DeliverablesDialog({ collab, onOpenChange, onDone }: { collab: Collaboration | null; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [rows, setRows] = useState<LinkRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (collab) {
      setRows(initialLinks(collab));
      setError(null);
    }
  }, [collab]);

  const filled = rows.filter((r) => r.url.trim());
  const invalid = filled.some((r) => !isHttpUrl(r.url));
  const update = (i: number, patch: Partial<LinkRow>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = useMutation({
    mutationFn: () =>
      apiPost<Collaboration>(`/collaborations/${collab!.id}/deliverables`, {
        links: filled.map((r) => ({ url: r.url.trim(), type: r.type, posted_at: r.posted_at ? fromLocalInput(r.posted_at) : null })),
      }),
    onSuccess: () => {
      onDone();
      notifySuccess(t("Deliverable links recorded"), t("A reviewer now opens each link and checks the disclosure."));
      onOpenChange(false);
    },
    onError: (e) => {
      const msg = errorText(e);
      if (msg) setError(msg);
      else notifyError(e, t("Could not save the links"));
    },
  });

  return (
    <Dialog open={!!collab} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("Deliverable links")}</DialogTitle>
          <DialogDescription>
            {t("Paste the public link of each post the creator published. Agreed: {deliverables}. Links are checked by a person — nothing is fetched or scraped automatically.", {
              deliverables: deliverablesSummary(collab?.agreed_deliverables),
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_11rem_auto]">
              <SelectField aria-label={t("Deliverable type")} value={r.type} onValueChange={(v) => update(i, { type: (v ?? r.type) as DeliverableType })} options={DELIVERABLE_OPTIONS} />
              <Input aria-label={t("Post URL")} type="url" placeholder="https://" value={r.url} onChange={(e) => update(i, { url: e.target.value })} className={cn(r.url && !isHttpUrl(r.url) && "border-danger")} />
              <Input aria-label={t("Posted at")} type="datetime-local" value={r.posted_at} onChange={(e) => update(i, { posted_at: e.target.value })} />
              <Button type="button" variant="ghost" size="icon" aria-label={t("Remove link")} onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))} disabled={rows.length === 1}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((prev) => [...prev, { url: "", type: prev[prev.length - 1]?.type ?? "instagram_post", posted_at: "" }])} disabled={rows.length >= 20}>
            <Plus /> {t("Add link")}
          </Button>
        </div>
        {invalid && <Notice tone="warning">{t("Every link must be a full http(s) URL.")}</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button disabled={!filled.length || invalid} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Submit for verification")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Manual verification: the reviewer opens every link and confirms the agreed deliverables and the disclosure. */
function VerifyCollaborationDialog({ collab, onOpenChange, onDone }: { collab: Collaboration | null; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [decision, setDecision] = useState<"verified" | "rejected">("verified");
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const [disclosure, setDisclosure] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (collab) {
      setDecision("verified");
      setOpened(new Set());
      setDisclosure(false);
      setNotes("");
      setError(null);
    }
  }, [collab]);

  const links: DeliverableLink[] = collab?.deliverable_links ?? [];
  const allOpened = links.length > 0 && links.every((_, i) => opened.has(i));
  const markOpened = (i: number, v = true) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (v) next.add(i);
      else next.delete(i);
      return next;
    });

  const canVerify = allOpened && (!collab?.disclosure_required || disclosure);
  const save = useMutation({
    mutationFn: () => apiPost<Collaboration>(`/collaborations/${collab!.id}/verify`, { decision, disclosure_confirmed: disclosure, notes: notes.trim() || null }),
    onSuccess: () => {
      onDone();
      notifySuccess(
        decision === "verified" ? t("Deliverables verified") : t("Deliverables rejected"),
        decision === "verified" ? t("The linked enrollment can now be verified for cashback.") : t("The creator can fix the posts; reopen when they do."),
      );
      onOpenChange(false);
    },
    onError: (e) => {
      const msg = errorText(e);
      if (msg) setError(msg);
      else notifyError(e, t("Could not save the decision"));
    },
  });

  return (
    <Dialog open={!!collab} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("Verify deliverables")}</DialogTitle>
          <DialogDescription>
            {collab?.creator_name ? `${collab.creator_name} · ` : ""}
            {t("Agreed: {deliverables}.", { deliverables: deliverablesSummary(collab?.agreed_deliverables) })}
            {collab?.verification_due_at && (
              <>
                {" "}
                {tx("Due {date}.", { date: <DateText value={collab.verification_due_at} /> })}
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <Notice tone="policy" title={t("Open each link yourself")}>
          {t("Check that every agreed deliverable is live and shows a clear sponsorship disclosure. Do not ask for, or judge on, reviews or ratings.")}
        </Notice>

        <ul className="divide-y divide-border rounded-md border border-border">
          {links.map((l, i) => (
            <li key={`${l.url}-${i}`} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <Checkbox checked={opened.has(i)} onCheckedChange={(v) => markOpened(i, !!v)} aria-label={t("Checked link {n}", { n: i + 1 })} />
              <span className="w-32 shrink-0 text-xs text-muted-foreground">{DELIVERABLE_LABELS[l.type] ?? l.type}</span>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 flex-1 items-center gap-1 truncate text-cherry hover:underline"
                onClick={() => markOpened(i)}
              >
                <span className="truncate">{l.url.replace(/^https?:\/\//, "")}</span>
                <ExternalLink className="size-3 shrink-0" />
              </a>
              {l.posted_at && <DateText value={l.posted_at} className="text-xs text-muted-foreground" />}
            </li>
          ))}
          {!links.length && <li className="px-3 py-2 text-sm text-muted-foreground">{t("No links recorded.")}</li>}
        </ul>
        {!allOpened && links.length > 0 && <p className="text-xs text-muted-foreground">{t("Open every link (or tick it after checking) before verifying.")}</p>}

        <div className="flex gap-2" role="radiogroup" aria-label={t("Decision")}>
          {(["verified", "rejected"] as const).map((d) => (
            <Button key={d} type="button" variant={decision === d ? (d === "rejected" ? "destructive" : "default") : "outline"} role="radio" aria-checked={decision === d} onClick={() => setDecision(d)}>
              {d === "verified" ? t("Verify") : t("Reject")}
            </Button>
          ))}
        </div>

        <label className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-sm">
          <Checkbox checked={disclosure} onCheckedChange={(v) => setDisclosure(!!v)} className="mt-0.5" />
          <span>
            <span className="font-medium">{t("Every post shows a clear sponsorship disclosure")}</span>
            <span className="block text-xs text-muted-foreground">
              {collab?.disclosure_required ? t("Required to verify. If it is missing, reject and ask the creator to add it.") : t("Disclosure is not required for this collaboration.")}
            </span>
          </span>
        </label>

        <FormField label={t("Notes")} htmlFor="vc-notes" required={decision === "rejected"} hint={decision === "rejected" ? t("Explain what is missing.") : t("Optional.")}>
          <Textarea id="vc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </FormField>
        {error && <Notice tone="danger">{error}</Notice>}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button
            variant={decision === "rejected" ? "destructive" : "default"}
            disabled={decision === "verified" ? !canVerify : !notes.trim()}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {decision === "verified" ? t("Verify deliverables") : t("Reject deliverables")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
