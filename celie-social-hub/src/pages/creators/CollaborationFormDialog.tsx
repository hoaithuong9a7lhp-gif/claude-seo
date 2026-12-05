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
  const campaignOptions = (campaigns.data ?? []).filter((c) => c.status !== "ended").map((c) => ({ value: c.id, label: `${c.name} (${c.status})` }));

  const toggle = (t: DeliverableType, on: boolean) =>
    setPicked((prev) => {
      const next = { ...prev };
      if (on) next[t] = prev[t] ?? { quantity: 1, notes: "" };
      else delete next[t];
      return next;
    });
  const setItem = (t: DeliverableType, patch: Partial<{ quantity: number; notes: string }>) => setPicked((prev) => ({ ...prev, [t]: { ...prev[t]!, ...patch } }));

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
      notifySuccess("Collaboration agreed", "Record the service when it is done; the verification window starts then.");
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, "Could not create the collaboration"),
  });

  return (
    <Dialog open={!!creator} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>New collaboration</DialogTitle>
          <DialogDescription>
            Record what {creator?.display_name} separately agreed to post. Deliverables are verified by a person after the service.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-5 max-h-[62vh] space-y-4 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin">
          <FormGrid>
            <FormField label="Campaign" htmlFor="co-campaign" hint="Optional. Links the collaboration to a campaign enrollment when the service is recorded.">
              <SelectField id="co-campaign" value={campaignId} onValueChange={setCampaignId} options={campaignOptions} emptyLabel="No campaign" />
            </FormField>
            <FormField label="Agreed at" htmlFor="co-agreed" hint="Studio time.">
              <Input id="co-agreed" type="datetime-local" value={agreedAt} onChange={(e) => setAgreedAt(e.target.value)} />
            </FormField>
          </FormGrid>

          <FormField label="Agreed deliverables" required hint="Pick each post type and how many. Reviews and ratings are never a deliverable.">
            <ul className="divide-y divide-border rounded-md border border-border">
              {DELIVERABLE_TYPES.map((t) => {
                const item = picked[t];
                return (
                  <li key={t} className={cn("grid items-center gap-2 px-3 py-2 sm:grid-cols-[12rem_5rem_minmax(0,1fr)]", item && "bg-muted/40")}>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox checked={!!item} onCheckedChange={(v) => toggle(t, !!v)} />
                      {DELIVERABLE_LABELS[t]}
                    </label>
                    {item ? (
                      <>
                        <Input
                          aria-label={`${DELIVERABLE_LABELS[t]} quantity`}
                          type="number"
                          min={1}
                          max={20}
                          className="num h-7"
                          value={item.quantity}
                          onChange={(e) => setItem(t, { quantity: Number(e.target.value) })}
                        />
                        <Input aria-label={`${DELIVERABLE_LABELS[t]} notes`} className="h-7" placeholder="Notes (optional)" maxLength={500} value={item.notes} onChange={(e) => setItem(t, { notes: e.target.value })} />
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </FormField>

          <FormField label="Agreement summary" htmlFor="co-summary">
            <Textarea id="co-summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} placeholder="What was agreed, in plain words." />
          </FormField>

          <Notice tone="policy" title="Disclosure required">
            Every post in this collaboration must carry a clear sponsorship disclosure; verification checks it. The creator gives their honest opinion — content is never
            conditional on a positive review or rating.
          </Notice>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!deliverables.length} loading={save.isPending} onClick={() => save.mutate()}>
            Record collaboration
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
