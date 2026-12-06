import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ImagePlus, Languages, MoreHorizontal, Save, Send, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { CONTENT_FORMATS, CONTENT_LANGUAGES, CONTENT_PILLARS, type ContentLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, PILLAR_LABELS, formatInt, humanize, t, tServer, tx } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { SelectField } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChipInput, normalizeHashtag } from "@/components/data/ChipInput";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { EmptyState } from "@/components/data/EmptyState";
import { FormField, FormGrid } from "@/components/data/FormField";
import { ModeBadge } from "@/components/data/ModeBadge";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { DateText } from "@/components/data/Text";
import { MediaThumb } from "@/components/data/MediaThumb";
import { PlatformMark } from "@/components/social/PlatformMark";
import { enumOptions } from "@/hooks/useListQuery";
import { ApiError, apiDelete, apiGet, apiList, apiPatch, apiPost, apiPut } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useIntegrationStatus } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { GenerateDialog, GenerationLabel, type GenerateRequest } from "./GenerateDialog";
import { MediaPickerDialog } from "./MediaPickerDialog";
import { ScheduleDialog } from "./ScheduleDialog";
import { pct, type BrandVoice, type CampaignOption, type ContentDetail, type DuplicateCheck, type DuplicateMatch, type GenerateResult } from "./types";

interface FormState {
  title: string;
  pillar: string;
  format: string;
  primary_language: ContentLanguage;
  caption_vi: string;
  caption_en: string;
  caption_zh: string;
  hashtags: string[];
  call_to_action: string;
  campaign_id: string | null;
  requires_disclosure: boolean;
  sponsorship_disclosure: string;
  generation_mode: "human" | "template" | "ai";
  ai_provider: string | null;
  ai_model: string | null;
  generation_brief: string | null;
}

function toForm(item: ContentDetail | null): FormState {
  return {
    title: item?.title ?? "",
    pillar: item?.pillar ?? "nail_inspiration",
    format: item?.format ?? "post",
    primary_language: item?.primary_language ?? "vi",
    caption_vi: item?.caption_vi ?? "",
    caption_en: item?.caption_en ?? "",
    caption_zh: item?.caption_zh ?? "",
    hashtags: item?.hashtags ?? [],
    call_to_action: item?.call_to_action ?? "",
    campaign_id: item?.campaign_id ?? null,
    requires_disclosure: item?.requires_disclosure ?? false,
    sponsorship_disclosure: item?.sponsorship_disclosure ?? "",
    generation_mode: item?.generation_mode ?? "human",
    ai_provider: item?.ai_provider ?? null,
    ai_model: item?.ai_model ?? null,
    generation_brief: item?.generation_brief ?? null,
  };
}

/** Request body: empty strings become null so the API stores "no value". */
function toBody(f: FormState): Record<string, unknown> {
  const blank = (s: string) => (s.trim() ? s : null);
  return {
    title: f.title.trim(),
    pillar: f.pillar,
    format: f.format,
    primary_language: f.primary_language,
    caption_vi: blank(f.caption_vi),
    caption_en: blank(f.caption_en),
    caption_zh: blank(f.caption_zh),
    hashtags: f.hashtags,
    call_to_action: blank(f.call_to_action),
    campaign_id: f.campaign_id,
    requires_disclosure: f.requires_disclosure,
    sponsorship_disclosure: blank(f.sponsorship_disclosure),
    generation_mode: f.generation_mode,
    ai_provider: f.ai_provider,
    ai_model: f.ai_model,
    generation_brief: f.generation_brief,
  };
}

function diffBody(next: FormState, base: FormState): Record<string, unknown> {
  const a = toBody(next);
  const b = toBody(base);
  return Object.fromEntries(Object.entries(a).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(b[k])));
}

const CAPTION_KEY: Record<ContentLanguage, "caption_vi" | "caption_en" | "caption_zh"> = { vi: "caption_vi", en: "caption_en", zh: "caption_zh" };

export default function ContentEditorPage() {
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const detail = useQuery({ queryKey: ["content", id], queryFn: () => apiGet<ContentDetail>(`/content/${id}`), enabled: !isNew });

  if (!isNew && detail.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-9 w-96" />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Skeleton className="h-[480px]" />
          <Skeleton className="h-[480px]" />
        </div>
      </div>
    );
  }
  if (!isNew && (detail.error || !detail.data)) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <EmptyState
        className="py-24"
        title={notFound ? t("Content not found") : t("This content could not be loaded")}
        description={notFound ? t("It may have been deleted.") : detail.error instanceof Error ? detail.error.message : undefined}
        action={
          <Button asChild variant="outline">
            <Link to="/content">{t("Back to the studio")}</Link>
          </Button>
        }
      />
    );
  }
  return <Editor key={id} item={isNew ? null : detail.data!} />;
}

function Editor({ item }: { item: ContentDetail | null }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { me, can } = useAuth();
  const status = useIntegrationStatus();
  const aiLive = status.data?.ai.mode === "live";
  const isNew = !item;
  const perms = item?.permissions ?? { can_edit: can("content:write"), can_approve: false, can_publish: false };
  const editable = perms.can_edit;

  const [form, setForm] = useState<FormState>(() => toForm(item));
  const [baseline, setBaseline] = useState<FormState>(() => toForm(item));
  const [lang, setLang] = useState<ContentLanguage>(item?.primary_language ?? "vi");
  const [lastGeneration, setLastGeneration] = useState<GenerateResult | null>(null);
  const [dialog, setDialog] = useState<null | "generate" | "schedule" | "media" | "approve" | "changes" | "delete" | "archive" | "unschedule">(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);

  // Adopt fresh server state (after workflow actions) when there are no local edits.
  useEffect(() => {
    if (!item) return;
    const next = toForm(item);
    setBaseline(next);
    if (!dirty) setForm(next);
  }, [item?.updated_at, item?.status]);

  // Warn before closing the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const voice = useQuery({ queryKey: ["settings", "brand_voice"], queryFn: () => apiGet<BrandVoice>("/settings/brand_voice"), staleTime: 10 * 60_000 });
  const campaigns = useQuery({
    queryKey: ["/campaigns", { page_size: "100", purpose: "options" }],
    queryFn: () => apiList<CampaignOption>("/campaigns", { page_size: 100 }),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const campaignOptions = campaigns.data?.data ?? [];
  const maxLen = voice.data?.max_caption_length ?? 2200;

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["content", item?.id] });
    void qc.invalidateQueries({ queryKey: ["/content"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const save = useMutation({
    mutationFn: async () => {
      if (isNew) return apiPost<ContentDetail>("/content", toBody(form));
      const patch = diffBody(form, baseline);
      return apiPatch<ContentDetail>(`/content/${item!.id}`, patch);
    },
    onSuccess: (saved) => {
      if (isNew) {
        notifySuccess(t("Draft created"));
        void qc.invalidateQueries({ queryKey: ["/content"] });
        navigate(`/content/${saved.id}`, { replace: true });
        return;
      }
      const revoked = item && ["approved", "scheduled", "failed"].includes(item.status) && saved.status === "draft";
      notifySuccess(t("Saved"), revoked ? t("The text changed after approval, so it returned to draft and needs approval again.") : undefined);
      const next = toForm({ ...item!, ...saved });
      setBaseline(next);
      setForm(next);
      invalidate();
    },
    onError: (e) => notifyError(e, t("Could not save")),
  });

  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown; success: string; detail?: string }) => apiPost(`/content/${item!.id}/${path}`, body ?? {}),
    onSuccess: (_r, v) => {
      notifySuccess(v.success, v.detail);
      setDialog(null);
      invalidate();
    },
    onError: (e) => notifyError(e, t("The action failed")),
  });

  const remove = useMutation({
    mutationFn: () => apiDelete(`/content/${item!.id}`),
    onSuccess: () => {
      notifySuccess(t("Draft deleted"));
      void qc.invalidateQueries({ queryKey: ["/content"] });
      navigate("/content", { replace: true });
    },
    onError: (e) => notifyError(e, t("Could not delete")),
  });

  const saveMedia = useMutation({
    mutationFn: (ids: string[]) => apiPut<{ media_ids: string[]; approval_revoked: boolean }>(`/content/${item!.id}/media`, { media_ids: ids }),
    onSuccess: (r) => {
      notifySuccess(t("Media updated"), r.approval_revoked ? t("Approval was revoked because the media changed.") : undefined);
      setDialog(null);
      invalidate();
    },
    onError: (e) => notifyError(e, t("Could not update media")),
  });

  const translate = useMutation({
    mutationFn: (to: ContentLanguage) =>
      apiPost<{ translations: Partial<Record<ContentLanguage, string>>; model: string }>("/content/translate", {
        text: form[CAPTION_KEY[form.primary_language]],
        from: form.primary_language,
        to: [to],
      }),
    onSuccess: (r, to) => {
      const text = r.translations[to];
      if (text) {
        set(CAPTION_KEY[to], text);
        notifySuccess(t("Translated to {language}", { language: LANGUAGE_LABELS[to] }), t("Machine translation ({model}) — read it through before submitting.", { model: r.model }));
      }
    },
    onError: (e) => {
      if (e instanceof ApiError && (e.status === 503 || e.code === "integration_not_configured")) notifyError(new Error(t("Translation needs a live AI provider")), t("Translation unavailable"));
      else notifyError(e, t("Translation failed"));
    },
  });

  function applyDraft(result: GenerateResult, req: GenerateRequest) {
    setLastGeneration(result);
    setForm((f) => {
      const next = { ...f };
      for (const l of CONTENT_LANGUAGES) if (result.captions[l]) next[CAPTION_KEY[l]] = result.captions[l]!;
      next.hashtags = [...new Set([...f.hashtags, ...result.hashtags])].slice(0, 30);
      if (result.call_to_action) next.call_to_action = result.call_to_action;
      next.pillar = req.pillar;
      next.format = req.format;
      if (req.campaign_id) next.campaign_id = req.campaign_id;
      if (!f.title.trim()) next.title = req.brief.slice(0, 80);
      next.generation_mode = result.mode === "ai" ? "ai" : "template";
      next.ai_provider = result.mode === "ai" ? result.provider : null;
      next.ai_model = result.model ?? null;
      next.generation_brief = req.brief;
      if (req.campaign_id || req.pillar === "campaign") next.requires_disclosure = true;
      return next;
    });
    const first = CONTENT_LANGUAGES.find((l) => result.captions[l]);
    if (first) setLang(first);
  }

  function onCampaignChange(v: string | undefined) {
    const c = campaignOptions.find((x) => x.id === v);
    setForm((f) => ({
      ...f,
      campaign_id: v ?? null,
      requires_disclosure: v ? true : f.pillar === "campaign" ? true : f.requires_disclosure,
      sponsorship_disclosure: v && !f.sponsorship_disclosure.trim() && c?.disclosure_text ? c.disclosure_text : f.sponsorship_disclosure,
    }));
  }

  const needsDisclosure = !!form.campaign_id || form.pillar === "campaign";
  const disclosureMissing = needsDisclosure && (!form.requires_disclosure || !form.sponsorship_disclosure.trim());
  const captions = CONTENT_LANGUAGES.map((l) => form[CAPTION_KEY[l]]);
  const hasCaption = captions.some((c) => c.trim());
  const isAuthor = !!item && item.created_by === me?.user.id;
  const st = item?.status ?? "draft";

  return (
    <>
      <div className="mb-4">
        <Link to="/content" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> {t("Content studio")}
        </Link>
      </div>
      <header className="mb-5 flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="eyebrow">{isNew ? t("New draft") : PILLAR_LABELS[form.pillar as keyof typeof PILLAR_LABELS] ?? humanize(form.pillar)}</span>
            {item && <StatusBadge status={item.status} />}
            {dirty && <Badge tone="warning">{t("Unsaved changes")}</Badge>}
          </div>
          <h1 className="display truncate text-[28px] font-medium leading-tight">{form.title.trim() || t("Untitled draft")}</h1>
          {item && (
            <p className="mt-1 text-xs text-muted-foreground">
              {tx("Created by {name} · updated {when}", { name: item.created_by_name ?? t("unknown"), when: <DateText value={item.updated_at} relative /> })}
              {item.approved_by_name && (
                <>
                  {" "}
                  · {tx("approved by {name} {when}", { name: item.approved_by_name, when: <DateText value={item.approved_at} relative /> })}
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editable && can("content:write") && (
            <Button variant="outline" onClick={() => setDialog("generate")}>
              <Sparkles /> {t("Draft from brief")}
            </Button>
          )}
          {editable && (
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={(!dirty && !isNew) || !form.title.trim()}>
              <Save /> {isNew ? t("Create draft") : t("Save")}
            </Button>
          )}
          {item && (can("content:write") || perms.can_edit) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t("More actions")}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {!["scheduled", "publishing", "archived"].includes(st) && can("content:write") && (
                  <DropdownMenuItem onSelect={() => setDialog("archive")}>{t("Archive")}</DropdownMenuItem>
                )}
                {["draft", "changes_requested"].includes(st) && perms.can_edit && (
                  <DropdownMenuItem destructive onSelect={() => setDialog("delete")}>
                    <Trash2 /> {t("Delete draft")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      <Notice tone="policy" icon={<ShieldCheck />} className="mb-5">
        {t("Human approval is required before anything is published.")}
        {item && ["approved", "scheduled", "failed"].includes(item.status) && editable && ` ${t("Editing the captions, hashtags, disclosure or media returns this post to draft and revokes approval.")}`}
      </Notice>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Main column */}
        <div className="space-y-6">
          <Card>
            <CardContent className="space-y-4 py-4">
              <FormField label={t("Working title")} htmlFor="c-title" required hint={t("Internal only — not posted")}>
                <Input id="c-title" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={200} disabled={!editable} />
              </FormField>
              <FormGrid cols={3}>
                <FormField label={t("Pillar")} htmlFor="c-pillar">
                  <SelectField
                    id="c-pillar"
                    value={form.pillar}
                    disabled={!editable}
                    onValueChange={(v) => setForm((f) => ({ ...f, pillar: v ?? f.pillar, requires_disclosure: v === "campaign" ? true : f.requires_disclosure }))}
                    options={enumOptions(CONTENT_PILLARS, PILLAR_LABELS)}
                  />
                </FormField>
                <FormField label={t("Format")} htmlFor="c-format">
                  <SelectField id="c-format" value={form.format} disabled={!editable} onValueChange={(v) => set("format", v ?? form.format)} options={enumOptions(CONTENT_FORMATS)} />
                </FormField>
                <FormField label={t("Primary language")} htmlFor="c-lang">
                  <SelectField
                    id="c-lang"
                    value={form.primary_language}
                    disabled={!editable}
                    onValueChange={(v) => v && set("primary_language", v as ContentLanguage)}
                    options={enumOptions(CONTENT_LANGUAGES, LANGUAGE_LABELS)}
                  />
                </FormField>
              </FormGrid>
              {campaignOptions.length > 0 && (
                <FormField label={t("Campaign")} htmlFor="c-campaign">
                  <SelectField
                    id="c-campaign"
                    value={form.campaign_id}
                    disabled={!editable}
                    emptyLabel={t("Not part of a campaign")}
                    onValueChange={onCampaignChange}
                    options={campaignOptions.map((c) => ({ value: c.id, label: c.name }))}
                  />
                </FormField>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="items-center">
              <CardTitle>{t("Captions")}</CardTitle>
              {(lastGeneration || (form.generation_mode !== "human" && form.generation_mode)) && (
                <GenerationLabel result={lastGeneration ?? { mode: form.generation_mode === "ai" ? "ai" : "mock", model: form.ai_model ?? undefined }} />
              )}
            </CardHeader>
            <CardContent className="py-3">
              <Tabs value={lang} onValueChange={(v) => setLang(v as ContentLanguage)}>
                <TabsList>
                  {CONTENT_LANGUAGES.map((l) => (
                    <TabsTrigger key={l} value={l}>
                      {LANGUAGE_LABELS[l]}
                      {form.primary_language === l && <span className="text-[10px] uppercase tracking-wide text-subtle">{t("primary")}</span>}
                      <span className={cn("size-1.5 rounded-full", form[CAPTION_KEY[l]].trim() ? "bg-olive" : "bg-border-strong")} aria-hidden />
                    </TabsTrigger>
                  ))}
                </TabsList>
                {CONTENT_LANGUAGES.map((l) => {
                  const value = form[CAPTION_KEY[l]];
                  const over = value.length > maxLen;
                  const primaryText = form[CAPTION_KEY[form.primary_language]].trim();
                  return (
                    <TabsContent key={l} value={l} className="space-y-2">
                      <Textarea
                        aria-label={t("{language} caption", { language: LANGUAGE_LABELS[l] })}
                        rows={10}
                        value={value}
                        disabled={!editable}
                        onChange={(e) => set(CAPTION_KEY[l], e.target.value)}
                        placeholder={l === form.primary_language ? t("Write the caption, or draft one from a brief.") : t("Optional {language} version for international followers.", { language: LANGUAGE_LABELS[l] })}
                        className="font-[inherit] leading-relaxed"
                        lang={l}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className={cn("num", over ? "font-medium text-danger" : "text-muted-foreground")}>
                          {t("{count} / {max} characters", { count: formatInt(value.length), max: formatInt(maxLen) })}
                        </span>
                        {l !== form.primary_language && editable && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!primaryText || !aiLive}
                            loading={translate.isPending && translate.variables === l}
                            onClick={() => translate.mutate(l)}
                            title={!aiLive ? t("Translation needs a live AI provider") : !primaryText ? t("Write the primary caption first") : undefined}
                          >
                            <Languages /> {t("Translate from {language}", { language: LANGUAGE_LABELS[form.primary_language] })}
                          </Button>
                        )}
                      </div>
                      {l !== form.primary_language && !aiLive && status.data && <p className="text-[11.5px] text-subtle">{t("Translation needs a live AI provider.")}</p>}
                    </TabsContent>
                  );
                })}
              </Tabs>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 py-4">
              <FormField label={t("Hashtags")} htmlFor="c-tags" hint={t("Press Enter or comma to add. Hashtags not already in the caption are appended when posting.")}>
                <ChipInput id="c-tags" value={form.hashtags} onChange={(v) => set("hashtags", v)} normalize={normalizeHashtag} disabled={!editable} placeholder="#CelieGirls" />
              </FormField>
              {editable && voice.data && voice.data.default_hashtags.some((tag) => !form.hashtags.includes(tag)) && (
                <button
                  type="button"
                  className="-mt-2 text-xs text-cherry hover:underline"
                  onClick={() => set("hashtags", [...new Set([...form.hashtags, ...voice.data!.default_hashtags])])}
                >
                  {t("+ Add studio defaults ({tags})", { tags: voice.data.default_hashtags.join(" ") })}
                </button>
              )}
              <FormField label={t("Call to action")} htmlFor="c-cta">
                <Input id="c-cta" value={form.call_to_action} onChange={(e) => set("call_to_action", e.target.value)} maxLength={300} disabled={!editable} placeholder={t("Book via Zalo or DM us")} />
              </FormField>
              <div className="space-y-2 rounded-md border border-border p-3">
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <span className="font-medium">{t("Sponsorship disclosure")}</span>
                    <span className="block text-xs text-muted-foreground">{t("Required for campaign content and any post involving a gifted or discounted service.")}</span>
                  </span>
                  <Switch checked={form.requires_disclosure} onCheckedChange={(v) => set("requires_disclosure", v)} disabled={!editable} aria-label={t("Requires sponsorship disclosure")} />
                </label>
                {form.requires_disclosure && (
                  <Textarea
                    rows={2}
                    value={form.sponsorship_disclosure}
                    onChange={(e) => set("sponsorship_disclosure", e.target.value)}
                    maxLength={500}
                    disabled={!editable}
                    aria-label={t("Disclosure text")}
                    placeholder={t("#ad · Celie Nail Studio provided this service at a reduced price.")}
                  />
                )}
                {disclosureMissing && <p className="text-xs text-danger">{t("Campaign content needs a clear disclosure before it can be submitted.")}</p>}
              </div>
            </CardContent>
          </Card>

          <PostPreview form={form} lang={lang} />
        </div>

        {/* Side rail */}
        <aside className="space-y-4">
          {item && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Approval")}</CardTitle>
                <StatusBadge status={item.status} />
              </CardHeader>
              <CardContent className="space-y-3">
                <Stepper status={item.status} />
                {["draft", "changes_requested"].includes(st) && perms.can_edit && (
                  <>
                    <Button
                      className="w-full"
                      disabled={dirty || !hasCaption || disclosureMissing}
                      loading={action.isPending && action.variables?.path === "submit"}
                      onClick={() => action.mutate({ path: "submit", success: t("Submitted for approval"), detail: t("A manager will review it.") })}
                    >
                      <Send /> {t("Submit for approval")}
                    </Button>
                    {dirty && <p className="text-xs text-muted-foreground">{t("Save your changes before submitting.")}</p>}
                    {!hasCaption && <p className="text-xs text-muted-foreground">{t("Write at least one caption first.")}</p>}
                  </>
                )}
                {st === "in_review" && perms.can_approve && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button onClick={() => setDialog("approve")}>
                      <Check /> {t("Approve")}
                    </Button>
                    <Button variant="outline" onClick={() => setDialog("changes")}>
                      {t("Request changes")}
                    </Button>
                  </div>
                )}
                {st === "in_review" && !perms.can_approve && (
                  <p className="text-xs text-muted-foreground">
                    {isAuthor && item.approval_rules?.require_distinct_approver
                      ? t("Waiting for review. Someone other than the author must approve it.")
                      : t("Waiting for a reviewer with approval rights.")}
                  </p>
                )}
                {st === "approved" && perms.can_publish && (
                  <Button className="w-full" onClick={() => setDialog("schedule")} disabled={dirty}>
                    {t("Schedule…")}
                  </Button>
                )}
                {["scheduled", "failed"].includes(st) && perms.can_publish && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" onClick={() => setDialog("schedule")} disabled={dirty}>
                      {t("Reschedule")}
                    </Button>
                    <Button variant="ghost" onClick={() => setDialog("unschedule")}>
                      {t("Unschedule")}
                    </Button>
                  </div>
                )}
                {item.scheduled_at && (
                  <p className="text-xs text-muted-foreground">
                    {st === "published" ? t("Published") : t("Scheduled for")} <DateText value={item.published_at ?? item.scheduled_at} />
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {isNew && (
            <Card>
              <CardContent className="space-y-2 py-4 text-sm text-muted-foreground">
                <p>{t("Create the draft to attach media, check for duplicates and send it for approval.")}</p>
                <p className="text-xs">
                  {t("Generator")}: <ModeBadge mode={status.data?.ai.mode} title={tServer(status.data?.ai.detail)} />
                </p>
              </CardContent>
            </Card>
          )}

          {item && <DuplicatePanel itemId={item.id} captions={captions} initial={item.duplicates} />}

          {item && (
            <Card>
              <CardHeader className="items-center">
                <CardTitle>{t("Media")}</CardTitle>
                {editable && (
                  <Button variant="ghost" size="sm" onClick={() => setDialog("media")}>
                    <ImagePlus /> {item.media.length ? t("Change") : t("Attach")}
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                {item.media.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("No media attached. Instagram posts need at least one image or video.")}</p>
                ) : (
                  <ul className="grid grid-cols-3 gap-2">
                    {item.media.map((m) => (
                      <li key={m.id} className="relative aspect-square overflow-hidden rounded-sm border border-border bg-muted" title={m.filename}>
                        <MediaThumb id={m.id} mime={m.mime_type} alt={m.alt_text} />
                        {!m.alt_text && <span className="absolute inset-x-0 bottom-0 bg-ochre/90 px-1 text-center text-[9.5px] text-cream">{t("No alt text")}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          {item && item.jobs.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Publishing")}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {item.jobs.map((j) => (
                    <li key={j.id} className="flex items-start gap-2.5 px-4 py-2.5">
                      <PlatformMark platform={j.platform} className="size-6 text-[10px]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm">{j.profile_name}</span>
                          <StatusBadge status={j.status} />
                        </div>
                        {j.external_post_id && <div className="truncate text-[11px] text-muted-foreground">{t("Post id {id}", { id: j.external_post_id })}</div>}
                        {j.error && <div className="text-[11px] text-danger">{tServer(j.error)}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {item && item.reviews.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("History")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="space-y-3 border-l border-border pl-3">
                  {item.reviews.map((r) => (
                    <li key={r.id} className="relative text-sm">
                      <span className="absolute -left-[17px] top-1.5 size-2 rounded-full border border-surface bg-border-strong" aria-hidden />
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium">{humanize(r.decision)}</span>
                        <DateText value={r.created_at} relative className="text-[11px] text-muted-foreground" />
                      </div>
                      <div className="text-xs text-muted-foreground">{r.reviewer_name ?? t("System")}</div>
                      {r.comment && <p className="mt-1 whitespace-pre-wrap text-[13px]">{tServer(r.comment)}</p>}
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </aside>
      </div>

      <GenerateDialog
        open={dialog === "generate"}
        onOpenChange={(o) => setDialog(o ? "generate" : null)}
        defaults={{ pillar: form.pillar, format: form.format, primary_language: form.primary_language, campaign_id: form.campaign_id, brief: form.generation_brief }}
        campaigns={campaignOptions}
        onUse={applyDraft}
      />
      {item && (
        <>
          <ScheduleDialog open={dialog === "schedule"} onOpenChange={(o) => setDialog(o ? "schedule" : null)} content={item} onScheduled={invalidate} />
          <MediaPickerDialog
            open={dialog === "media"}
            onOpenChange={(o) => setDialog(o ? "media" : null)}
            initial={item.media.map((m) => m.id)}
            onSave={(ids) => saveMedia.mutate(ids)}
            saving={saveMedia.isPending}
          />
          <CommentDialog
            open={dialog === "approve"}
            onOpenChange={(o) => setDialog(o ? "approve" : null)}
            title={t("Approve this content")}
            description={t("You are approving the exact captions, hashtags, disclosure and media shown. Any later edit sends it back to draft.")}
            label={t("Comment (optional)")}
            confirm={t("Approve")}
            minLength={0}
            loading={action.isPending}
            onConfirm={(comment) => action.mutate({ path: "approve", body: { comment: comment || undefined }, success: t("Approved"), detail: t("It can now be scheduled.") })}
          />
          <CommentDialog
            open={dialog === "changes"}
            onOpenChange={(o) => setDialog(o ? "changes" : null)}
            title={t("Request changes")}
            description={t("Tell the author what to change. The draft goes back to them.")}
            label={t("What needs to change?")}
            confirm={t("Send back")}
            minLength={3}
            loading={action.isPending}
            onConfirm={(comment) => action.mutate({ path: "request-changes", body: { comment }, success: t("Changes requested") })}
          />
          <ConfirmDialog
            open={dialog === "unschedule"}
            onOpenChange={(o) => setDialog(o ? "unschedule" : null)}
            title={t("Unschedule this content?")}
            description={t("Queued publishing and open manual posting tasks are cancelled. It stays approved.")}
            confirmLabel={t("Unschedule")}
            onConfirm={() => action.mutateAsync({ path: "unschedule", success: t("Unscheduled") })}
          />
          <ConfirmDialog
            open={dialog === "archive"}
            onOpenChange={(o) => setDialog(o ? "archive" : null)}
            title={t("Archive this content?")}
            description={t("Archived content is hidden from the studio and calendar but kept for the record.")}
            confirmLabel={t("Archive")}
            onConfirm={() => action.mutateAsync({ path: "archive", success: t("Archived") })}
          />
          <ConfirmDialog
            open={dialog === "delete"}
            onOpenChange={(o) => setDialog(o ? "delete" : null)}
            title={t("Delete this draft?")}
            description={t("This cannot be undone.")}
            confirmLabel={t("Delete")}
            destructive
            onConfirm={() => remove.mutateAsync()}
          />
        </>
      )}
    </>
  );
}

const STEPS = [
  { key: "draft", label: t("Draft") },
  { key: "in_review", label: t("Review") },
  { key: "approved", label: t("Approved") },
  { key: "scheduled", label: t("Scheduled") },
  { key: "published", label: t("Published") },
];
const STEP_INDEX: Record<string, number> = { draft: 0, changes_requested: 0, in_review: 1, approved: 2, scheduled: 3, failed: 3, publishing: 3, published: 4, archived: -1 };

function Stepper({ status }: { status: string }) {
  const at = STEP_INDEX[status] ?? 0;
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label={t("Approval progress")}>
      {STEPS.map((s, i) => (
        <li key={s.key} className="space-y-1">
          <span className={cn("block h-1 rounded-full", i <= at ? (status === "failed" && i === 3 ? "bg-danger" : "bg-cherry") : "bg-cream-dark")} />
          <span className={cn("block truncate text-[10.5px]", i === at ? "font-medium text-foreground" : "text-subtle")}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function PostPreview({ form, lang }: { form: FormState; lang: ContentLanguage }) {
  const text = useMemo(() => {
    const caption = (form[CAPTION_KEY[lang]] || form[CAPTION_KEY[form.primary_language]] || "").trim();
    let body = caption;
    const missing = form.hashtags.filter((h) => !body.includes(h));
    if (missing.length) body = `${body}\n\n${missing.join(" ")}`;
    if (form.requires_disclosure && form.sponsorship_disclosure.trim() && !body.includes(form.sponsorship_disclosure.trim())) body = `${body}\n\n${form.sponsorship_disclosure.trim()}`;
    return body.trim();
  }, [form, lang]);
  return (
    <section>
      <h2 className="eyebrow mb-2">{t("Post preview · {language}", { language: LANGUAGE_LABELS[lang] })}</h2>
      <div className="rounded-md border border-dashed border-border-strong bg-background px-4 py-3">
        {text ? <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{text}</p> : <p className="text-sm text-subtle">{t("Nothing to preview yet.")}</p>}
      </div>
      <p className="mt-1.5 text-[11.5px] text-muted-foreground">{t("This is the exact text that is approved and posted, including appended hashtags and disclosure.")}</p>
    </section>
  );
}

function DuplicatePanel({ itemId, captions, initial }: { itemId: string; captions: string[]; initial: DuplicateMatch[] }) {
  const [check, setCheck] = useState<DuplicateCheck | null>(null);
  const key = captions.join("\u0000");
  useEffect(() => {
    const texts = captions.filter((text) => text.trim().length >= 12);
    if (!texts.length) {
      setCheck(null);
      return;
    }
    const ctrl = { cancelled: false };
    const timer = setTimeout(() => {
      apiPost<DuplicateCheck>("/content/check-duplicates", { texts: texts.slice(0, 3), exclude_id: itemId })
        .then((r) => !ctrl.cancelled && setCheck(r))
        .catch(() => undefined);
    }, 1200);
    return () => {
      ctrl.cancelled = true;
      clearTimeout(timer);
    };
  }, [key, itemId]);

  const matches = check?.matches ?? initial;
  const block = check?.block_threshold ?? 0.85;
  const blocked = matches.some((m) => m.score >= block);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Similarity check")}</CardTitle>
        {matches.length === 0 ? <Badge tone="success">{t("Original")}</Badge> : blocked ? <Badge tone="danger">{t("Too similar")}</Badge> : <Badge tone="warning">{t("Similar")}</Badge>}
      </CardHeader>
      <CardContent className="space-y-2">
        {matches.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("No close matches among past posts. Checked as you type.")}</p>
        ) : (
          <>
            <ul className="space-y-1.5">
              {matches.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                  <Link to={`/content/${m.id}`} className="truncate hover:text-cherry hover:underline">
                    {m.title}
                  </Link>
                  <span className={cn("num shrink-0 text-xs font-medium", m.score >= block ? "text-danger" : "text-warning")}>{pct(m.score)}</span>
                </li>
              ))}
            </ul>
            <p className="text-[11.5px] text-muted-foreground">
              {blocked ? t("Submission is blocked at {pct} similarity — rewrite it in a fresh way.", { pct: pct(block) }) : t("Submissions are blocked at {pct} similarity.", { pct: pct(block) })}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CommentDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  confirm,
  minLength,
  loading,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: ReactNode;
  label: string;
  confirm: string;
  minLength: number;
  loading: boolean;
  onConfirm: (comment: string) => void;
}) {
  const [comment, setComment] = useState("");
  useEffect(() => {
    if (open) setComment("");
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormField label={label} htmlFor="review-comment" required={minLength > 0}>
          <Textarea id="review-comment" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} autoFocus />
        </FormField>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button onClick={() => onConfirm(comment.trim())} loading={loading} disabled={comment.trim().length < minLength}>
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
