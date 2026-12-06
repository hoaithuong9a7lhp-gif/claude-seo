import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { FlaskConical, Sparkles } from "lucide-react";
import { CONTENT_FORMATS, CONTENT_LANGUAGES, CONTENT_PILLARS, type ContentLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, PILLAR_LABELS, t, tServer } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SelectField } from "@/components/ui/select";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { enumOptions } from "@/hooks/useListQuery";
import { apiPost } from "@/lib/api";
import { notifyError } from "@/lib/notify";
import type { CampaignOption, GenerateResult } from "./types";

export interface GenerateRequest {
  pillar: string;
  brief: string;
  languages: ContentLanguage[];
  format: string;
  campaign_id: string | null;
  tone?: string;
}

/** Label every generated draft honestly: template output is never presented as AI. */
export function GenerationLabel({ result }: { result: Pick<GenerateResult, "mode" | "model"> }) {
  return result.mode === "mock" ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-ochre/30 bg-ochre-50 px-2 py-px text-[11px] font-medium text-warning">
      <FlaskConical className="size-3" /> {t("Template draft - not AI generated")}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-olive/30 bg-olive-50 px-2 py-px text-[11px] font-medium text-success">
      <Sparkles className="size-3" /> {result.model ? t("AI draft · {model} — review before use", { model: result.model }) : t("AI draft — review before use")}
    </span>
  );
}

export function GenerateDialog({
  open,
  onOpenChange,
  defaults,
  campaigns,
  onUse,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaults: { pillar: string; format: string; primary_language: ContentLanguage; campaign_id: string | null; brief: string | null };
  campaigns: CampaignOption[];
  onUse: (result: GenerateResult, request: GenerateRequest) => void;
}) {
  const [req, setReq] = useState<GenerateRequest>({ pillar: "nail_inspiration", brief: "", languages: ["vi"], format: "post", campaign_id: null });
  const [result, setResult] = useState<GenerateResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setReq({
      pillar: defaults.pillar,
      brief: defaults.brief ?? "",
      languages: [defaults.primary_language],
      format: defaults.format,
      campaign_id: defaults.campaign_id,
      tone: "",
    });
  }, [open, defaults.pillar, defaults.brief, defaults.primary_language, defaults.format, defaults.campaign_id]);

  const generate = useMutation({
    mutationFn: () => apiPost<GenerateResult>("/content/generate", { ...req, tone: req.tone?.trim() || undefined }),
    onSuccess: setResult,
    onError: (e) => notifyError(e, t("Could not generate a draft")),
  });

  const toggleLang = (l: ContentLanguage, on: boolean) =>
    setReq((r) => ({ ...r, languages: on ? [...new Set([...r.languages, l])] : r.languages.filter((x) => x !== l) }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{t("Draft captions from a brief")}</DialogTitle>
          <DialogDescription>{t("The studio's brand voice, default hashtags and any campaign disclosure are applied. Nothing is saved until you choose to use the draft.")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="space-y-4">
            <FormField label={t("Brief")} htmlFor="gen-brief" required hint={t("What is the post about? Mention the service, offer or story.")}>
              <Textarea
                id="gen-brief"
                rows={5}
                value={req.brief}
                maxLength={2000}
                onChange={(e) => setReq((r) => ({ ...r, brief: e.target.value }))}
                placeholder={t("Cherry-red retro French tips for the Christmas season; book via Zalo.")}
              />
            </FormField>
            <FormGrid>
              <FormField label={t("Pillar")} htmlFor="gen-pillar">
                <SelectField id="gen-pillar" value={req.pillar} onValueChange={(v) => setReq((r) => ({ ...r, pillar: v ?? r.pillar }))} options={enumOptions(CONTENT_PILLARS, PILLAR_LABELS)} />
              </FormField>
              <FormField label={t("Format")} htmlFor="gen-format">
                <SelectField id="gen-format" value={req.format} onValueChange={(v) => setReq((r) => ({ ...r, format: v ?? r.format }))} options={enumOptions(CONTENT_FORMATS)} />
              </FormField>
              {campaigns.length > 0 && (
                <FormField label={t("Campaign")} htmlFor="gen-campaign" className="sm:col-span-2">
                  <SelectField
                    id="gen-campaign"
                    value={req.campaign_id}
                    emptyLabel={t("No campaign")}
                    onValueChange={(v) => setReq((r) => ({ ...r, campaign_id: v ?? null }))}
                    options={campaigns.map((c) => ({ value: c.id, label: c.name }))}
                  />
                </FormField>
              )}
              <FormField label={t("Tone (optional)")} htmlFor="gen-tone" className="sm:col-span-2">
                <Input id="gen-tone" value={req.tone ?? ""} maxLength={200} onChange={(e) => setReq((r) => ({ ...r, tone: e.target.value }))} placeholder={t("e.g. playful, festive")} />
              </FormField>
            </FormGrid>
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">{t("Languages")}</legend>
              <div className="flex gap-4">
                {CONTENT_LANGUAGES.map((l) => (
                  <label key={l} className="flex items-center gap-1.5 text-sm">
                    <Checkbox checked={req.languages.includes(l)} onCheckedChange={(c) => toggleLang(l, !!c)} />
                    {LANGUAGE_LABELS[l]}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button onClick={() => generate.mutate()} loading={generate.isPending} disabled={req.brief.trim().length < 3 || req.languages.length === 0}>
              <Sparkles /> {result ? t("Generate again") : t("Generate draft")}
            </Button>
          </div>

          <div className="min-h-64 rounded-md border border-border bg-background p-4">
            {!result ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                <Sparkles className="size-5 text-subtle" />
                {t("The draft appears here for review.")}
              </div>
            ) : (
              <div className="space-y-4">
                <GenerationLabel result={result} />
                {CONTENT_LANGUAGES.filter((l) => result.captions[l]).map((l) => (
                  <div key={l}>
                    <div className="eyebrow mb-1">{LANGUAGE_LABELS[l]}</div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{result.captions[l]}</p>
                  </div>
                ))}
                {result.call_to_action && (
                  <div>
                    <div className="eyebrow mb-1">{t("Call to action")}</div>
                    <p className="text-sm">{result.call_to_action}</p>
                  </div>
                )}
                {result.hashtags.length > 0 && <p className="text-sm text-ink-blue">{result.hashtags.join(" ")}</p>}
                {result.notes.length > 0 && (
                  <Notice tone="info" title={t("Notes")}>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {result.notes.map((n) => (
                        <li key={n}>{tServer(n)}</li>
                      ))}
                    </ul>
                  </Notice>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button
            disabled={!result}
            onClick={() => {
              if (!result) return;
              onUse(result, req);
              onOpenChange(false);
            }}
          >
            {t("Use this draft")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
