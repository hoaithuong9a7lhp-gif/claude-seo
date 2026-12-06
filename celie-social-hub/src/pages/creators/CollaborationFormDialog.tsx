import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DELIVERABLE_TYPES, type DeliverableType } from "@shared/constants";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { humanize, t } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { DELIVERABLE_LABELS, type Collaboration, type Creator } from "./types";

type Picked = Partial<Record<DeliverableType, { quantity: number; notes: string }>>;

export function CollaborationFormDialog({ creator, onOpenChange }: { creator: Creator | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [campaignId, setCampaignId] = useState<string | undefined>();
  const [picked, setPicked] = useState<Picked>({});
  const [summary, setSummary] = useState("");
  const [agreedAt, setAgreedAt] = useState("");

  useEffect(() => {
    if (creator) {
      setCampaignId(undefined);
      setPicked({});
      setSummary("");
      setAgreedAt(toLocalInput(new Date().toISOString()));
    }
  }, [creator]);

  const campaigns = useQuery({
    queryKey: ["/campaigns", { purpose: "options" }],
    queryFn: () => apiGet<{ id: string; name: string; status: string }[]>("/campaigns"),
    enabled: !!creator && can("campaigns:read"),
  });
  const campaignOptions = (campaigns.data ?? []).filter((c) => c.status !== "ended").map((c) => ({ value: c.id, label: `${c.name} (${humanize(c.status)})` }));

  const toggle = (kind: DeliverableType, on: boolean) =>
    setPicked((prev) => {
      const next = { ...prev };
      if (on) next[kind] = prev[kind] ?? { quantity: 1, notes: "" };
      else delete next[kind];
      return next;
    });
  const setItem = (kind: DeliverableType, patch: Partial<{ quantity: number; notes: string }>) => setPicked((prev) => ({ ...prev, [kind]: { ...prev[kind]!, ...patch } }));

  const deliverables = (Object.entries(picked) as [DeliverableType, { quantity: number; notes: string }][]).map(([type, v]) => ({
    type,
    quantity: Math.min(20, Math.max(1, Math.round(v.quantity || 1))),
    ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
  }));

  const save = useMutation({
    mutationFn: () =>
      apiPost<Collaboration>(`/creators/${creator!.id}/collaborations`, {
        campaign_id: campaignId ?? null,
        agreed_deliverables: deliverables,
        agreement_summary: summary.trim() || null,
        agreed_at: agreedAt ? (fromLocalInput(agreedAt) ?? undefined) : undefined,
        disclosure_required: true,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["creator", creator!.id] });
      void qc.invalidateQueries({ queryKey: ["/collaborations"] });
      void qc.invalidateQueries({ queryKey: ["/creators"] });
      notifySuccess(t("Collaboration agreed"), t("Record the service when it is done; the verification window starts then."));
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not create the collaboration")),
  });

  return (
    <Dialog open={!!creator} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("New collaboration")}</DialogTitle>
          <DialogDescription>
            {t("Record what {name} separately agreed to post. Deliverables are verified by a person after the service.", { name: creator?.display_name ?? "" })}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-5 max-h-[62vh] space-y-4 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin">
          <FormGrid>
            <FormField label={t("Campaign")} htmlFor="co-campaign" hint={t("Optional. Links the collaboration to a campaign enrollment when the service is recorded.")}>
              <SelectField id="co-campaign" value={campaignId} onValueChange={setCampaignId} options={campaignOptions} emptyLabel={t("No campaign")} />
            </FormField>
            <FormField label={t("Agreed at")} htmlFor="co-agreed" hint={t("Studio time.")}>
              <Input id="co-agreed" type="datetime-local" value={agreedAt} onChange={(e) => setAgreedAt(e.target.value)} />
            </FormField>
          </FormGrid>

          <FormField label={t("Agreed deliverables")} required hint={t("Pick each post type and how many. Reviews and ratings are never a deliverable.")}>
            <ul className="divide-y divide-border rounded-md border border-border">
              {DELIVERABLE_TYPES.map((kind) => {
                const item = picked[kind];
                return (
                  <li key={kind} className={cn("grid items-center gap-2 px-3 py-2 sm:grid-cols-[12rem_5rem_minmax(0,1fr)]", item && "bg-muted/40")}>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox checked={!!item} onCheckedChange={(v) => toggle(kind, !!v)} />
                      {DELIVERABLE_LABELS[kind]}
                    </label>
                    {item ? (
                      <>
                        <Input
                          aria-label={t("{type} quantity", { type: DELIVERABLE_LABELS[kind] })}
                          type="number"
                          min={1}
                          max={20}
                          className="num h-7"
                          value={item.quantity}
                          onChange={(e) => setItem(kind, { quantity: Number(e.target.value) })}
                        />
                        <Input
                          aria-label={t("{type} notes", { type: DELIVERABLE_LABELS[kind] })}
                          className="h-7"
                          placeholder={t("Notes (optional)")}
                          maxLength={500}
                          value={item.notes}
                          onChange={(e) => setItem(kind, { notes: e.target.value })}
                        />
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </FormField>

          <FormField label={t("Agreement summary")} htmlFor="co-summary">
            <Textarea id="co-summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} placeholder={t("What was agreed, in plain words.")} />
          </FormField>

          <Notice tone="policy" title={t("Disclosure required")}>
            {t(
              "Every post in this collaboration must carry a clear sponsorship disclosure; verification checks it. The creator gives their honest opinion — content is never conditional on a positive review or rating.",
            )}
          </Notice>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button disabled={!deliverables.length} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Record collaboration")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
